//! Synchronous HTTPS transport for the map window's worker threads. No caller
//! chooses a URL, method, filesystem path, header or authentication material.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex, MutexGuard,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::{Foundation::SYSTEMTIME, Networking::WinHttp::WinHttpTimeToSystemTime};

const AGENT: &str = "nearlyMac/0.3 (Windows desktop maps)";
const TILE_LIMIT: usize = 512 * 1024;
const WEEK: u64 = 7 * 86400;
const CACHE_BYTES: usize = 4 * 1024 * 1024;
const TTL: Duration = Duration::from_secs(300);

#[derive(Clone, Copy, PartialEq, Eq)]
enum Source {
    Tile,
    Search,
    Route,
}
impl Source {
    fn host(self) -> &'static str {
        match self {
            Self::Tile => "tile.openstreetmap.org",
            Self::Search => "photon.komoot.io",
            Self::Route => "routing.openstreetmap.de",
        }
    }
    fn limit(self) -> usize {
        match self {
            Self::Tile => TILE_LIMIT,
            Self::Search => 256 * 1024,
            Self::Route => CACHE_BYTES,
        }
    }
    fn gate(self) -> &'static Mutex<Gate> {
        static TILES: Mutex<Gate> = Mutex::new(Gate::new());
        static SEARCH: Mutex<Gate> = Mutex::new(Gate::new());
        static ROUTES: Mutex<Gate> = Mutex::new(Gate::new());
        match self {
            Self::Tile => &TILES,
            Self::Search => &SEARCH,
            Self::Route => &ROUTES,
        }
    }
}

fn lock<T>(v: &Mutex<T>) -> MutexGuard<'_, T> {
    v.lock().unwrap_or_else(|e| e.into_inner())
}

struct Gate {
    busy: u8,
    next: Option<Instant>,
}
impl Gate {
    const fn new() -> Self {
        Self {
            busy: 0,
            next: None,
        }
    }
    fn reserve(&mut self, source: Source, now: Instant) -> Result<(), String> {
        if let Some(t) = self.next.filter(|t| *t > now) {
            let wait = t.duration_since(now).as_secs() + 1;
            return Err(format!("地图服务请求过于频繁，请在 {wait} 秒后再试。"));
        }
        let max = if source == Source::Tile { 4 } else { 1 };
        if self.busy >= max {
            return Err("正在处理其他地图请求，请稍后重试。".into());
        }
        self.busy += 1;
        if source != Source::Tile {
            self.next = Some(
                now + Duration::from_millis(if source == Source::Search { 2000 } else { 1100 }),
            );
        }
        Ok(())
    }
    fn pause(&mut self, now: Instant, secs: u64) {
        self.next = self
            .next
            .max(Some(now + Duration::from_secs(secs.clamp(1, 604800))));
    }
}
struct Permit(Source);
impl Permit {
    fn acquire(source: Source) -> Result<Self, String> {
        lock(source.gate()).reserve(source, Instant::now())?;
        Ok(Self(source))
    }
}
impl Drop for Permit {
    fn drop(&mut self) {
        lock(self.0.gate()).busy -= 1;
    }
}

fn utc() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}
fn http_seconds(text: &str) -> Option<u64> {
    let mut time = SYSTEMTIME::default();
    let value = wide(text);
    if unsafe { WinHttpTimeToSystemTime(value.as_ptr(), &mut time) } == 0 {
        return None;
    }
    let y = time.wYear as u64;
    if !(1970..=9999).contains(&y) || !(1..=12).contains(&time.wMonth) || time.wDay == 0 {
        return None;
    }
    let leap_count = |v: u64| v / 4 - v / 100 + v / 400;
    let leap = leap_count(y) > leap_count(y - 1);
    let month_lengths = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    let days = (y - 1970) * 365 + leap_count(y - 1) - leap_count(1969)
        + month_lengths[..usize::from(time.wMonth - 1)]
            .iter()
            .sum::<u64>()
        + u64::from(time.wDay - 1);
    Some(
        days * 86400
            + u64::from(time.wHour) * 3600
            + u64::from(time.wMinute) * 60
            + u64::from(time.wSecond),
    )
}
fn retry_seconds(header: Option<&str>, now: u64) -> u64 {
    header
        .and_then(|s| {
            s.trim()
                .parse::<u64>()
                .ok()
                .or_else(|| http_seconds(s).map(|t| t.saturating_sub(now)))
        })
        .unwrap_or(60)
        .clamp(1, 604800)
}
fn safe_tag(s: &str) -> bool {
    let value = s.strip_prefix("W/").unwrap_or(s);
    value.len() >= 2
        && value.len() <= 256
        && value.starts_with('"')
        && value.ends_with('"')
        && value.as_bytes()[1..value.len() - 1]
            .iter()
            .all(|&b| b.is_ascii_graphic() && b != b'"')
}
fn lifetime(cache_control: &str, expires: Option<&str>, now: u64) -> Option<u64> {
    let mut ttl = WEEK;
    for directive in cache_control.split(',').map(str::trim) {
        if directive.eq_ignore_ascii_case("no-store") {
            return None;
        }
        if let Some((key, value)) = directive.split_once('=') {
            if key.trim().eq_ignore_ascii_case("max-age") {
                if let Ok(seconds) = value.trim().trim_matches('"').parse::<u64>() {
                    ttl = ttl.max(seconds);
                }
            }
        }
    }
    if let Some(t) = expires.and_then(http_seconds) {
        ttl = ttl.max(t.saturating_sub(now));
    }
    Some(now.saturating_add(ttl))
}
struct Response {
    bytes: Vec<u8>,
    fresh_until: Option<u64>,
    tag: String,
    not_modified: bool,
}
// Use a single HTTP pool. Win10's Schannel cannot negotiate TLS 1.3, which
// some road servers require. Rustls negotiates TLS while Windows still validates
// the chain and hostname. No plaintext fallback, redirects or user-supplied URLs.
fn agent() -> &'static ureq::Agent {
    use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
    static CLIENT: std::sync::OnceLock<ureq::Agent> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        let config = TlsConfig::builder()
            .provider(TlsProvider::Rustls)
            .root_certs(RootCerts::PlatformVerifier)
            .build();
        ureq::Agent::config_builder()
            .user_agent(AGENT)
            .https_only(true)
            .tls_config(config)
            .timeout_connect(Some(Duration::from_secs(8)))
            .timeout_global(Some(Duration::from_secs(30)))
            .http_status_as_error(false)
            .max_redirects(0)
            .build()
            .new_agent()
    })
}
fn request_error(error: ureq::Error) -> String {
    // Do not include queries, tile coordinates or addresses in messages.
    #[cfg(test)]
    eprintln!("地图网络诊断 · {error}");
    match error {
        ureq::Error::Timeout(_) => "地图服务响应超时。",
        ureq::Error::Rustls(_) | ureq::Error::Tls(_) => {
            "地图服务的 HTTPS 握手或证书验证失败，已停止连接。"
        }
        ureq::Error::BodyExceedsLimit(_) => "地图服务响应超过大小限制。",
        _ => "无法连接地图服务，请检查网络和系统代理。",
    }
    .into()
}
fn fetch(source: Source, path: &str, previous_tag: &str) -> Result<Response, String> {
    let _permit = Permit::acquire(source)?;
    let address = format!("https://{}{}", source.host(), path);
    let mut request = agent().get(address).header("Accept-Encoding", "identity");
    if source == Source::Tile {
        request = request.header("Accept", "image/png");
        if safe_tag(previous_tag) {
            request = request.header("If-None-Match", previous_tag);
        }
    } else {
        request = request
            .header("Accept", "application/json, application/geo+json")
            .header("Accept-Language", "zh-CN, zh;q=0.9, en;q=0.7");
    }
    let mut response = request.call().map_err(request_error)?;
    let status = response.status().as_u16();
    let header = |name: &str| response.headers().get(name).and_then(|v| v.to_str().ok());
    match status {
        200 => {}
        304 if source == Source::Tile && safe_tag(previous_tag) => {}
        429 | 503 => {
            let delay = retry_seconds(header("Retry-After"), utc());
            lock(source.gate()).pause(Instant::now(), delay);
            return Err(format!("地图服务繁忙，请在 {delay} 秒后再试。"));
        }
        300..=399 => return Err("地图服务重定向已阻止。".into()),
        400 if source == Source::Route => {
            return Err("未找到可用道路，请调整起终点或出行方式。".into())
        }
        _ => return Err(format!("地图请求失败，HTTP {status}。")),
    }
    let tag = header("ETag")
        .filter(|s| safe_tag(s))
        .unwrap_or_default()
        .to_owned();
    let fresh_until = lifetime(
        header("Cache-Control").unwrap_or_default(),
        header("Expires"),
        utc(),
    );
    if status == 304 {
        return Ok(Response {
            bytes: vec![],
            fresh_until,
            tag,
            not_modified: true,
        });
    }
    let mime = header("Content-Type")
        .unwrap_or_default()
        .to_ascii_lowercase();
    let format = mime.split(';').next().unwrap_or("").trim();
    if !(match source {
        Source::Tile => format == "image/png",
        _ => matches!(
            format,
            "application/json" | "application/geo+json" | "application/vnd.geo+json"
        ),
    }) {
        return Err("地图服务返回的内容类型不符合预期。".into());
    }
    if header("Content-Length")
        .and_then(|s| s.parse::<u64>().ok())
        .is_some_and(|n| n > source.limit() as u64)
    {
        return Err("地图服务响应超过大小限制。".into());
    }
    let bytes = response
        .body_mut()
        .with_config()
        .limit(source.limit() as u64)
        .read_to_vec()
        .map_err(request_error)?;
    Ok(Response {
        bytes,
        fresh_until,
        tag,
        not_modified: false,
    })
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Tile {
    z: u32,
    x: u32,
    y: u32,
}
impl Tile {
    fn parse(data: &Value) -> Result<Self, String> {
        let read = |field: &str| {
            data[field]
                .as_u64()
                .and_then(|n| u32::try_from(n).ok())
                .ok_or("瓦片坐标无效。")
        };
        let (z, x, y) = (read("z")?, read("x")?, read("y")?);
        if z > 19 || x >= 1 << z || y >= 1 << z {
            return Err("瓦片坐标超出地图范围。".into());
        }
        Ok(Self { z, x, y })
    }
    fn request(self) -> String {
        format!("/{}/{}/{}.png", self.z, self.x, self.y)
    }
    fn path(self) -> Result<PathBuf, String> {
        let root =
            PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("未找到本机应用数据目录。")?);
        if !root.is_absolute() {
            return Err("应用数据目录无效。".into());
        }
        Ok(root
            .join("nearlyMac")
            .join("Maps")
            .join("osm-v1")
            .join(self.z.to_string())
            .join(self.x.to_string())
            .join(format!("{}.tile", self.y)))
    }
}
fn valid_tile(bytes: &[u8]) -> bool {
    bytes.len() <= TILE_LIMIT
        && bytes.len() >= 45
        && bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x01\0\0\0\x01\0")
        && bytes.ends_with(b"\0\0\0\0IEND\xaeB\x60\x82")
}
struct TileRecord {
    until: u64,
    tag: String,
    png: Vec<u8>,
}
impl TileRecord {
    fn decode(bytes: &[u8]) -> Option<Self> {
        let mut fields = bytes.splitn(4, |b| *b == b'\n');
        if fields.next()? != b"NM-TILE-1" {
            return None;
        }
        let until = std::str::from_utf8(fields.next()?).ok()?.parse().ok()?;
        let tag = std::str::from_utf8(fields.next()?).ok()?;
        let png = fields.next()?;
        if !valid_tile(png) || (!tag.is_empty() && !safe_tag(tag)) {
            return None;
        }
        Some(Self {
            until,
            tag: tag.to_owned(),
            png: png.to_vec(),
        })
    }
    fn read(path: &Path) -> Option<Self> {
        let mut bytes = Vec::new();
        fs::File::open(path)
            .ok()?
            .take((TILE_LIMIT + 512) as u64)
            .read_to_end(&mut bytes)
            .ok()?;
        Self::decode(&bytes)
    }
    fn write(&self, path: &Path) -> io::Result<()> {
        static TEMP_ID: AtomicU64 = AtomicU64::new(0);
        fs::create_dir_all(path.parent().ok_or(io::ErrorKind::InvalidInput)?)?;
        let temp = path.with_extension(format!(
            "{}.{}.tmp",
            std::process::id(),
            TEMP_ID.fetch_add(1, Ordering::Relaxed)
        ));
        let mut file = fs::File::create_new(&temp)?;
        let result = (|| -> io::Result<()> {
            writeln!(file, "NM-TILE-1\n{}\n{}", self.until, self.tag)?;
            file.write_all(&self.png)?;
            file.flush()?;
            drop(file);
            fs::rename(&temp, path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result
    }
    fn value(&self) -> Value {
        Value::String(format!(
            "data:image/png;base64,{}",
            STANDARD.encode(&self.png)
        ))
    }
}
fn tile(input: &Value) -> Result<Value, String> {
    let id = Tile::parse(input)?;
    let path = id.path()?;
    // Re-check the cache after any overlapping request for the same key.
    static SHARDS: [Mutex<()>; 64] = [const { Mutex::new(()) }; 64];
    let shard = (id.x ^ id.y.wrapping_mul(17) ^ id.z) as usize % SHARDS.len();
    let _guard = lock(&SHARDS[shard]);
    let cached = TileRecord::read(&path);
    if let Some(record) = cached.as_ref().filter(|v| v.until > utc()) {
        return Ok(record.value());
    }
    let old_tag = cached.as_ref().map(|t| t.tag.as_str()).unwrap_or_default();
    let response = fetch(Source::Tile, &id.request(), old_tag)?;
    let mut record = if response.not_modified {
        let mut old = cached.ok_or("没有可复用的瓦片。")?;
        if !response.tag.is_empty() {
            old.tag = response.tag;
        }
        old
    } else {
        if !valid_tile(&response.bytes) {
            return Err("地图瓦片格式无效。".into());
        }
        TileRecord {
            until: 0,
            tag: response.tag,
            png: response.bytes,
        }
    };
    if let Some(until) = response.fresh_until {
        record.until = until;
        record
            .write(&path)
            .map_err(|_| "无法写入地图缓存，请检查本机应用数据目录。")?;
    }
    Ok(record.value())
}

// Geocoding and route responses are never written to disk by this transport.
// Keep only a small, expiring, in-process set of successful lookups.
struct Remembered {
    path: String,
    bytes: Vec<u8>,
    created: Instant,
}
#[derive(Default)]
struct Memory(VecDeque<Remembered>);
impl Memory {
    fn lookup(&mut self, path: &str, now: Instant) -> Option<Value> {
        self.0
            .retain(|entry| now.saturating_duration_since(entry.created) < TTL);
        self.0
            .iter()
            .find(|r| r.path == path)
            .and_then(|r| serde_json::from_slice(&r.bytes).ok())
    }
    fn add(&mut self, path: String, value: &Value, now: Instant) {
        let Ok(bytes) = serde_json::to_vec(value) else {
            return;
        };
        if bytes.len() > CACHE_BYTES {
            return;
        }
        self.0.retain(|r| r.path != path);
        while self.0.len() >= 24
            || self.0.iter().map(|r| r.bytes.len()).sum::<usize>() + bytes.len() > CACHE_BYTES
        {
            self.0.pop_front();
        }
        self.0.push_back(Remembered {
            path,
            bytes,
            created: now,
        });
    }
}
fn query(
    source: Source,
    path: String,
    parse: fn(&Value) -> Result<Value, String>,
) -> Result<Value, String> {
    static MEMORY: Mutex<Memory> = Mutex::new(Memory(VecDeque::new()));
    if let Some(value) = lock(&MEMORY).lookup(&path, Instant::now()) {
        return Ok(value);
    }
    let response = fetch(source, &path, "")?;
    let data: Value =
        serde_json::from_slice(&response.bytes).map_err(|_| "地图服务返回数据格式无效。")?;
    let value = parse(&data)?;
    if response.fresh_until.is_some() {
        lock(&MEMORY).add(path, &value, Instant::now());
    }
    Ok(value)
}
fn search_path(value: &Value) -> Result<String, String> {
    let q = value["q"].as_str().ok_or("缺少地点名称。")?;
    if q.is_empty()
        || q.len() > 800
        || q.chars().count() > 200
        || q.chars().any(char::is_control)
        || q.trim().is_empty()
    {
        return Err("请输入 1 至 200 个字符的地点名称。".into());
    }
    let encoded = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("q", q.trim())
        .append_pair("limit", "10")
        .finish();
    Ok(format!("/api/?{encoded}"))
}
fn coords(value: &Value) -> Option<(f64, f64)> {
    let [lon, lat] = value.as_array()?.as_slice() else {
        return None;
    };
    let (lon, lat) = (lon.as_f64()?, lat.as_f64()?);
    if !(-180.0..=180.0).contains(&lon) || !(-90.0..=90.0).contains(&lat) {
        return None;
    }
    Some((lon, lat))
}
fn text(value: &Value) -> String {
    value
        .as_str()
        .unwrap_or("")
        .trim()
        .chars()
        .filter(|c| {
            !c.is_control() && !matches!(*c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
        .take(150)
        .collect()
}
fn search_places(response: &Value) -> Result<Value, String> {
    let rows = response["features"]
        .as_array()
        .ok_or("地点查询结果格式无效。")?;
    let mut result = Vec::new();
    for row in rows.iter().take(10) {
        if row["geometry"]["type"] != "Point" {
            continue;
        }
        let Some((lon, lat)) = coords(&row["geometry"]["coordinates"]) else {
            continue;
        };
        let props = &row["properties"];
        let mut parts = Vec::new();
        for field in [
            "name",
            "street",
            "housenumber",
            "district",
            "city",
            "state",
            "country",
        ] {
            let part = text(&props[field]);
            if !part.is_empty() && !parts.contains(&part) {
                parts.push(part);
            }
        }
        if parts.is_empty() {
            continue;
        }
        let name = parts.join(" · ").chars().take(240).collect::<String>();
        result.push(json!({"name":name,"lat":lat,"lon":lon}));
    }
    Ok(Value::Array(result))
}
fn route_path(value: &Value) -> Result<String, String> {
    let mode = match value["mode"].as_str() {
        Some(s @ ("car" | "bike" | "foot")) => s,
        _ => return Err("请选择驾车、骑行或步行。".into()),
    };
    let (a, b) = coords(&value["from"]).ok_or("起点坐标无效。")?;
    let (c, d) = coords(&value["to"]).ok_or("终点坐标无效。")?;
    if a == c && b == d {
        return Err("起点与终点不能相同。".into());
    }
    // FOSSGIS runs one instance per vehicle. The routed-* prefix selects it.
    Ok(format!("/routed-{mode}/route/v1/driving/{a:.6},{b:.6};{c:.6},{d:.6}?overview=full&steps=true&geometries=geojson&generate_hints=false"))
}

fn instruction(step: &Value) -> String {
    let m = &step["maneuver"];
    let kind = m["type"].as_str().unwrap_or("");
    let direction = match m["modifier"].as_str().unwrap_or("") {
        "uturn" => "掉头",
        "right" => "右转",
        "left" => "左转",
        "sharp right" => "向右急转",
        "sharp left" => "向左急转",
        "slight right" => "向右前方",
        "slight left" => "向左前方",
        "straight" => "直行",
        _ => "继续前进",
    };
    let road = text(&step["name"]);
    let mut line = match kind {
        "depart" => "从起点出发".into(),
        "arrive" => return "到达目的地".into(),
        "roundabout" | "rotary" | "roundabout turn" => {
            if let Some(n) = m["exit"].as_u64() {
                format!("进入环岛，从第 {n} 个出口离开")
            } else {
                "进入环岛".into()
            }
        }
        "exit roundabout" | "exit rotary" => "离开环岛".into(),
        "merge" => format!("{direction}并入主路"),
        "fork" => format!("在岔路口{direction}"),
        "on ramp" => format!("{direction}进入匝道"),
        "off ramp" => format!("{direction}驶出匝道"),
        "end of road" => format!("在道路尽头{direction}"),
        _ if step["mode"] == "ferry" => "搭乘渡轮".into(),
        _ => direction.into(),
    };
    if !road.is_empty() {
        line.push_str(" · ");
        line.push_str(&road);
    }
    line
}
fn amount(value: &Value) -> Option<f64> {
    value.as_f64().filter(|v| (0.0..=1e9).contains(v))
}
fn route_result(response: &Value) -> Result<Value, String> {
    if response["code"] != "Ok" {
        return Err("未找到可用路线，请调整起终点或出行方式。".into());
    }
    let route = &response["routes"][0];
    let distance = amount(&route["distance"]).ok_or("未返回有效路线距离。")?;
    let duration = amount(&route["duration"]).ok_or("未返回有效路线时间。")?;
    let points = route["geometry"]["coordinates"]
        .as_array()
        .filter(|rows| (2..=120000).contains(&rows.len()))
        .ok_or("路线缺少坐标或过长，请缩短范围。")?;
    if points.iter().any(|p| coords(p).is_none()) {
        return Err("路线包含无法识别的坐标。".into());
    }
    let steps: Vec<Value> = route["legs"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|leg| leg["steps"].as_array().into_iter().flatten())
        .take(750)
        .filter_map(|s| Some(json!({"text":instruction(s),"distance":amount(&s["distance"])?})))
        .collect();
    Ok(json!({"distance":distance,"duration":duration,"points":points,"steps":steps}))
}
pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    match action {
        "maps.tile" => tile(data),
        "maps.search" => query(Source::Search, search_path(data)?, search_places),
        "maps.route" => query(Source::Route, route_path(data)?, route_result),
        _ => Err("未知的地图操作。".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_xyz_routes_and_encoded_queries() {
        let id = Tile::parse(&json!({"z":19,"x":524287,"y":0})).unwrap();
        assert_eq!(id.request(), "/19/524287/0.png");
        for bad in [
            json!({"z":20,"x":0,"y":0}),
            json!({"z":0,"x":1,"y":0}),
            json!({"z":1,"x":"1","y":0}),
            json!({"z":2,"x":-1,"y":3}),
            json!({"z":3,"x":0,"y":8}),
        ] {
            assert!(Tile::parse(&bad).is_err());
        }
        assert_eq!(
            search_path(&json!({"q":"a &?#%/"})).unwrap(),
            "/api/?q=a+%26%3F%23%25%2F&limit=10"
        );
        for bad in ["", "  ", "test\r\nX-Header:bad"] {
            assert!(search_path(&json!({"q":bad})).is_err());
        }
        for mode in ["car", "bike", "foot"] {
            let path = route_path(&json!({"mode":mode,"from":[1,2],"to":[3,4]})).unwrap();
            assert!(path.starts_with(&format!(
                "/routed-{mode}/route/v1/driving/1.000000,2.000000;3.000000,4.000000?"
            )));
        }
        assert!(route_path(&json!({"mode":"car/../","from":[0,1],"to":[2,3]})).is_err());
        for v in [
            json!([181, 0]),
            json!([0, -91]),
            json!([0, 1, 2]),
            json!(["0", 0]),
        ] {
            assert_eq!(coords(&v), None);
        }
        assert!(handle("maps.open", &json!({})).is_err());
    }
    #[test]
    fn limit_and_cache() {
        let now = Instant::now();
        let mut gate = Gate::new();
        assert!(gate.reserve(Source::Route, now).is_ok());
        gate.busy = 0;
        assert!(gate
            .reserve(Source::Route, now + Duration::from_secs(1))
            .is_err());
        assert!(gate
            .reserve(Source::Route, now + Duration::from_millis(1100))
            .is_ok());
        gate.busy = 0;
        gate.pause(now, 120);
        assert!(gate
            .reserve(Source::Route, now + Duration::from_secs(119))
            .is_err());
        let mut quota = Gate::new();
        for _ in 0..4 {
            assert!(quota.reserve(Source::Tile, now).is_ok());
        }
        assert!(quota.reserve(Source::Tile, now).is_err());
        let mut memory = Memory::default();
        memory.add("test".into(), &json!([1, 2]), now);
        assert_eq!(memory.lookup("test", now), Some(json!([1, 2])));
        assert!(memory.lookup("test", now + TTL).is_none());
        assert!(memory.0.is_empty());
    }
    #[test]
    fn response_headers_and_tile_validation() {
        assert_eq!(lifetime("public, max-age=30", None, 10), Some(WEEK + 10));
        assert_eq!(lifetime("max-age=800000", None, 10), Some(800010));
        assert_eq!(lifetime("private, no-store", None, 10), None);
        assert_eq!(retry_seconds(Some("45"), 0), 45);
        assert_eq!(
            retry_seconds(Some("Wed, 21 Oct 2015 07:28:00 GMT"), 1445412470),
            10
        );
        assert!(safe_tag("W/\"abc\""));
        assert!(!safe_tag("\"abc\r\nInjected: 1\""));
        assert!(!valid_tile(b"<html>not an image</html>"));
        let mut data =
            b"NM-TILE-1\n1234\n\"abc\"\n\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x01\0\0\0\x01\0".to_vec();
        data.extend_from_slice(&[0; 16]);
        data.extend_from_slice(b"\0\0\0\0IEND\xaeB\x60\x82");
        let tile = TileRecord::decode(&data).unwrap();
        assert_eq!(tile.until, 1234);
        assert_eq!(tile.tag, "\"abc\"");
        data.pop();
        assert!(TileRecord::decode(&data).is_none());
    }
    #[test]
    fn parse_geocoder_and_route() {
        let data = json!({"features":[
            {"geometry":{"type":"Point","coordinates":[2,1]},"properties":{"name":"A","city":"A","country":"B"}},
            {"geometry":{"type":"Point","coordinates":[1,93]},"properties":{"name":"bad"}}
        ]});
        assert_eq!(
            search_places(&data).unwrap(),
            json!([{"name":"A · B","lat":1.0,"lon":2.0}])
        );
        let mut sample = json!({"code":"Ok","routes":[{"geometry":{"coordinates":[[1,2],[3,4]]},"duration":6.2,"distance":29.4,
            "legs":[{"steps":[{"maneuver":{"type":"turn","modifier":"left"},"distance":23,"name":"甲街"},
            {"maneuver":{"type":"arrive"},"distance":0}]}]}]});
        let converted = route_result(&sample).unwrap();
        assert_eq!(converted["steps"][0]["text"], "左转 · 甲街");
        assert_eq!(converted["steps"][1]["text"], "到达目的地");
        sample["routes"][0]["geometry"]["coordinates"][0] = json!([1, 91]);
        assert!(route_result(&sample).is_err());
    }
    #[test]
    #[ignore = "Contacts three public map services once each, using only Berlin landmarks"]
    fn public_landmarks() {
        let mut failed = false;
        for (name, data) in [
            ("maps.tile", json!({"z":10,"x":550,"y":335})),
            ("maps.search", json!({"q":"Brandenburger Tor Berlin"})),
            (
                "maps.route",
                json!({"mode":"foot","from":[13.377704,52.516275],"to":[13.376227,52.518620]}),
            ),
        ] {
            match handle(name, &data) {
                Ok(result) => {
                    let count = match name {
                        "maps.tile" => result.as_str().unwrap_or("").len(),
                        "maps.search" => result.as_array().map_or(0, Vec::len),
                        _ => result["points"].as_array().map_or(0, Vec::len),
                    };
                    println!("{name}: {count}");
                    failed |= count == 0;
                }
                Err(e) => {
                    eprintln!("{name}: {e}");
                    failed = true;
                }
            }
        }
        assert!(!failed, "one or more public map checks failed");
    }
}
