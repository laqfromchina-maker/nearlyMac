//! nearlyMac's DMG library. Import is always passive. An optional, separately
//! confirmed Scion trial is restricted to a temporary Windows AppContainer.
mod runtime;
use base64::prelude::*;
pub use runtime::shutdown;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    ffi::OsString,
    fs::{self, File, OpenOptions},
    io::{self, Cursor, Read, Seek, Write},
    os::windows::{
        ffi::OsStringExt,
        fs::{MetadataExt, OpenOptionsExt},
        process::CommandExt,
    },
    path::{Component, Path, PathBuf, Prefix},
    process::{Command, Stdio},
    ptr::null_mut,
    sync::{mpsc, Mutex},
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Storage::FileSystem::{FILE_ATTRIBUTE_REPARSE_POINT, FILE_SHARE_READ},
    System::{Com::CoTaskMemFree, Threading::CREATE_NO_WINDOW},
    UI::{
        Controls::Dialogs::*,
        Shell::{FOLDERID_LocalAppData, FOLDERID_ProgramFiles, SHGetKnownFolderPath},
        WindowsAndMessaging::*,
    },
};
type Reply = Result<Value, String>;
const OWNER: &str = "LumaDesktop.MacApps.1";
const MB: usize = 1024 * 1024;
static CHANGES: Mutex<()> = Mutex::new(());

fn folder(id: &windows_sys::core::GUID) -> Result<PathBuf, String> {
    unsafe {
        let mut p = null_mut();
        if SHGetKnownFolderPath(id, 0, null_mut(), &mut p) < 0 || p.is_null() {
            return Err("无法定位 Windows 用户目录".into());
        }
        let mut len = 0;
        while *p.add(len) != 0 {
            len += 1;
        }
        let path = PathBuf::from(OsString::from_wide(std::slice::from_raw_parts(p, len)));
        CoTaskMemFree(p.cast());
        Ok(path)
    }
}
fn local(path: &Path) -> bool {
    path.is_absolute()
        && matches!(path.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)))
        && !path
            .as_os_str()
            .to_string_lossy()
            .get(2..)
            .unwrap_or_default()
            .contains(':')
}
fn regular(path: &Path) -> bool {
    fs::symlink_metadata(path)
        .is_ok_and(|m| m.is_file() && m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0)
}
fn library() -> Result<PathBuf, String> {
    let app = folder(&FOLDERID_LocalAppData)?.join("LumaDesktop");
    let lib = app.join("MacApps");
    for dir in [&app, &lib] {
        if !local(dir) {
            return Err("资料库需要本地磁盘".into());
        }
        if let Err(e) = fs::create_dir(dir) {
            if e.kind() != io::ErrorKind::AlreadyExists {
                return Err(e.to_string());
            }
        }
        let m = fs::symlink_metadata(dir).map_err(|e| e.to_string())?;
        if !m.is_dir() || m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err("资料库不能是链接或重定向目录".into());
        }
    }
    Ok(lib)
}
fn dmg(path: &Path) -> bool {
    local(path)
        && path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("dmg"))
        && regular(path)
}

fn archiver() -> Result<PathBuf, String> {
    if let Some(path) = crate::bundled::seven_zip() {
        return Ok(path);
    }
    let path = folder(&FOLDERID_ProgramFiles)?.join(r"7-Zip\7z.exe");
    if regular(&path) && regular(&path.with_file_name("7z.dll")) {
        Ok(path)
    } else {
        Err("未找到完整的 7-Zip。请重新运行 nearlyMac 安装包进行修复，或安装 64 位 7-Zip。".into())
    }
}

fn seven(image: &Path, member: Option<&str>, limit: usize) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new(archiver()?);
    if member.is_some() {
        cmd.args(["x", "-so"]);
    } else {
        cmd.args(["l", "-slt", "-ba", "-sccUTF-8"]);
    }
    cmd.args(["-spd", "-bd", "-y", "--"]).arg(image);
    if let Some(name) = member {
        cmd.arg(name);
    }
    let mut child = cmd
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| format!("未能启动 7-Zip · {e}"))?;
    let stdout = child.stdout.take().ok_or("无法读取 7-Zip 输出")?;
    let (send, recv) = mpsc::sync_channel(1);
    let start = Instant::now();
    thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = send.send(
            stdout
                .take(limit as u64 + 1)
                .read_to_end(&mut buf)
                .map(|_| buf),
        );
    });
    let result = loop {
        if start.elapsed() > Duration::from_secs(40) {
            break Err("读取镜像超时");
        }
        match child.try_wait() {
            Ok(Some(status)) if status.success() => {
                break recv
                    .recv_timeout(Duration::from_secs(2))
                    .ok()
                    .and_then(Result::ok)
                    .filter(|v| v.len() <= limit)
                    .ok_or("镜像项目超出大小限制")
            }
            Ok(None) => thread::sleep(Duration::from_millis(15)),
            _ => break Err("无法读取镜像，文件可能受损、已加密或不受支持"),
        }
    };
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result.map_err(str::to_owned)
}

fn leaf(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 255
        && !matches!(name, "." | "..")
        && !name.starts_with('@')
        && !name.ends_with([' ', '.'])
        && !name
            .chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
}
fn root_plist(path: &str) -> bool {
    let Some(prefix) = path.strip_suffix(r"\Contents\Info.plist") else {
        return false;
    };
    let mut parts = prefix.split('\\');
    let first = parts.next().unwrap_or_default();
    let app = match parts.next() {
        Some(_) if first.ends_with(".app") => return false,
        Some(app) => app,
        None => first,
    };
    leaf(first) && leaf(app) && app.ends_with(".app") && parts.next().is_none()
}
fn member(image: &Path, listing: &str, name: &str, max: usize) -> Result<Vec<u8>, String> {
    if !name.split('\\').all(leaf) {
        return Err("应用包中的文件名无效".into());
    }
    let mut records = listing.split("\n\n").filter(|block| {
        block
            .lines()
            .next()
            .and_then(|line| line.strip_prefix("Path = "))
            == Some(name)
    });
    let block = records
        .next()
        .ok_or_else(|| format!("镜像中找不到 {name}"))?;
    if records.next().is_some()
        || !block.lines().any(|s| s == "Folder = -")
        || block.lines().any(|s| {
            s.starts_with("Mode = l")
                || s.starts_with("Symbolic Link =")
                || s.starts_with("Hard Link =")
                || s == "Alternate Stream = +"
        })
    {
        return Err("不支持重名文件、链接或备用数据流".into());
    }
    let size = block
        .lines()
        .find_map(|s| s.strip_prefix("Size = ")?.parse::<usize>().ok())
        .filter(|n| *n > 0 && *n <= max)
        .ok_or("镜像项目超出大小限制")?;
    let data = seven(image, Some(name), size)?;
    if data.len() != size {
        return Err("镜像项目长度不符".into());
    }
    Ok(data)
}

// A modern ICNS container stores ready-to-display PNG members. Retain only
// one small icon and do not load SVG, HTML or external references.
fn png(icon: &[u8]) -> Option<String> {
    if icon.get(..4)? != b"icns" {
        return None;
    }
    let mut chunks = icon.get(8..)?;
    let mut best = None;
    let mut distance = u32::MAX;
    while chunks.len() >= 8 {
        let n = u32::from_be_bytes(chunks[4..8].try_into().ok()?) as usize;
        let part = chunks.get(8..n)?;
        chunks = &chunks[n..];
        if part.len() >= 24
            && part.len() <= 256 * 1024
            && part.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        {
            let width = u32::from_be_bytes(part[16..20].try_into().ok()?);
            if part[16..20] == part[20..24]
                && (32..=512).contains(&width)
                && width.abs_diff(128) < distance
            {
                distance = width.abs_diff(128);
                best = Some(part);
            }
        }
    }
    Some(format!(
        "data:image/png;base64,{}",
        BASE64_STANDARD.encode(best?)
    ))
}

fn version(n: u32) -> String {
    if n == 0 {
        String::new()
    } else if n & 255 == 0 {
        format!("{}.{}", n >> 16, (n >> 8) & 255)
    } else {
        format!("{}.{}.{}", n >> 16, (n >> 8) & 255, n & 255)
    }
}
fn number(data: &[u8], offset: usize, little: bool) -> Option<u32> {
    let b = data.get(offset..)?.get(..4)?.try_into().ok()?;
    Some(if little {
        u32::from_le_bytes(b)
    } else {
        u32::from_be_bytes(b)
    })
}

fn slice(data: &[u8], deps: &mut BTreeSet<String>) -> Option<Value> {
    let (le, header) = match number(data, 0, false)? {
        0xfeedface => (false, 28),
        0xfeedfacf => (false, 32),
        0xcefaedfe => (true, 28),
        0xcffaedfe => (true, 32),
        _ => return None,
    };
    if number(data, 12, le)? != 2 {
        return None;
    } // MH_EXECUTE
    let arch = match number(data, 4, le)? {
        7 => "x86".into(),
        0x01000007 => "x86_64".into(),
        12 => "arm".into(),
        0x0100000c if number(data, 8, le)? & 0xff == 2 => "arm64e".into(),
        0x0100000c => "arm64".into(),
        18 => "PowerPC".into(),
        n => format!("CPU {n:#x}"),
    };
    let count = number(data, 16, le)?;
    if count == 0 || count > 4096 {
        return None;
    }
    let mut cmds = data.get(header..)?.get(..number(data, 20, le)? as usize)?;
    let (mut min, mut sdk) = (0, 0);
    for _ in 0..count {
        let kind = number(cmds, 0, le)? & 0x7fff_ffff;
        let len = number(cmds, 4, le)? as usize;
        if len < 8 {
            return None;
        }
        let cmd = cmds.get(..len)?;
        match kind {
            0xc | 0xe | 0x18 | 0x1f | 0x23 => {
                let rest = cmd.get(number(cmd, 8, le)? as usize..)?;
                let end = rest.iter().position(|&b| b == 0)?;
                if (1..=512).contains(&end) && deps.len() < 128 {
                    deps.insert(String::from_utf8_lossy(&rest[..end]).into_owned());
                }
            }
            0x24 => {
                min = number(cmd, 8, le)?;
                sdk = number(cmd, 12, le)?;
            }
            0x32 if number(cmd, 8, le)? == 1 => {
                min = number(cmd, 12, le)?;
                sdk = number(cmd, 16, le)?;
            }
            _ => {}
        }
        cmds = &cmds[len..];
    }
    Some(json!({"arch":arch,"minOS":version(min),"sdk":version(sdk)}))
}

fn macho(data: &[u8]) -> Option<(Vec<Value>, BTreeSet<String>)> {
    let mut deps = BTreeSet::new();
    let mut targets = Vec::new();
    let magic = number(data, 0, false)?;
    if matches!(magic, 0xcafebabe | 0xcafebabf | 0xbebafeca | 0xbfbafeca) {
        let le = matches!(magic, 0xbebafeca | 0xbfbafeca);
        let wide = matches!(magic, 0xcafebabf | 0xbfbafeca);
        let count = number(data, 4, le)?;
        if !(1..=16).contains(&count) {
            return None;
        }
        for i in 0..count as usize {
            let base = 8 + i * if wide { 32 } else { 20 };
            let field = |n| {
                let x = number(data, n, le)?;
                if !wide {
                    return Some(x as usize);
                }
                let y = number(data, n + 4, le)?;
                let (hi, lo) = if le { (y, x) } else { (x, y) };
                if hi == 0 {
                    Some(lo as usize)
                } else {
                    None
                }
            };
            let off = field(base + 8)?;
            let len = field(base + if wide { 16 } else { 12 })?;
            targets.push(slice(data.get(off..)?.get(..len)?, &mut deps)?);
        }
    } else {
        targets.push(slice(data, &mut deps)?);
    }
    Some((targets, deps))
}

fn inspect(image: &Path) -> Reply {
    let listing = String::from_utf8(seven(image, None, 24 * MB)?)
        .map_err(|_| "无法读取镜像目录")?
        .replace("\r\n", "\n");
    let mut roots = listing
        .lines()
        .filter_map(|s| s.strip_prefix("Path = "))
        .filter(|n| root_plist(n));
    let path = roots.next().ok_or("未在镜像根目录找到可检查的 .app 包")?;
    if roots.next().is_some() {
        return Err("镜像中有多个主应用，暂不支持".into());
    }
    let contents = path.strip_suffix("Info.plist").ok_or("缺少应用信息")?;
    let bytes = member(image, &listing, path, MB)?;
    let plist =
        plist::Value::from_reader(Cursor::new(&bytes)).map_err(|_| "Info.plist 解析失败")?;
    let dict = plist.as_dictionary().ok_or("Info.plist 格式不正确")?;
    let get = |key: &str| {
        dict.get(key)
            .and_then(|v| v.as_string())
            .unwrap_or_default()
            .chars()
            .filter(|c| !c.is_control())
            .take(256)
            .collect::<String>()
    };
    let exe = get("CFBundleExecutable");
    if !leaf(&exe) {
        return Err("未找到有效的主程序名称".into());
    }
    let binary = member(
        image,
        &listing,
        &format!(r"{contents}MacOS\{exe}"),
        128 * MB,
    )?;
    let (targets, deps) = macho(&binary).ok_or("主程序不是受支持的 Mach-O 可执行文件")?;
    let mut icon = get("CFBundleIconFile");
    if icon.is_empty() {
        icon = "icon.icns".into();
    }
    if !icon.ends_with(".icns") {
        icon.push_str(".icns");
    }
    let preview = if leaf(&icon) {
        member(
            image,
            &listing,
            &format!(r"{contents}Resources\{icon}"),
            8 * MB,
        )
        .ok()
        .and_then(|data| png(&data))
    } else {
        None
    };
    let name = [get("CFBundleDisplayName"), get("CFBundleName"), exe.clone()]
        .into_iter()
        .find(|s| !s.is_empty())
        .unwrap_or_default();
    Ok(json!({
        "name":name,"bundleId":get("CFBundleIdentifier"),"version":get("CFBundleShortVersionString"),
        "build":get("CFBundleVersion"),"minOS":get("LSMinimumSystemVersion"),"executable":exe,
        "architectures":targets.iter().map(|t|t["arch"].clone()).collect::<Vec<_>>(),
        "targets":targets,"dependencies":deps,"icon":preview.unwrap_or_default(),"compatible":false,
    }))
}

fn digest(file: &mut File) -> Result<String, String> {
    digest_while(file, || true)
}
fn digest_while(file: &mut File, keep_reading: impl Fn() -> bool) -> Result<String, String> {
    let mut sha = Sha256::new();
    let mut buf = vec![0; MB];
    loop {
        if !keep_reading() {
            return Err("已取消校验".into());
        }
        let n = file.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        sha.update(&buf[..n]);
    }
    Ok(format!("{:x}", sha.finalize()))
}

fn valid(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}
fn record(root: &Path, id: &str) -> Option<Value> {
    if !valid(id) {
        return None;
    }
    let sidecar = root.join(format!("{id}.json"));
    let image = root.join(format!("{id}.dmg"));
    if !regular(&sidecar) || !regular(&image) || fs::metadata(&sidecar).ok()?.len() > MB as u64 {
        return None;
    }
    let mut data: Value = serde_json::from_slice(&fs::read(sidecar).ok()?).ok()?;
    if data["library"] != OWNER
        || data["id"] != id
        || data["size"].as_u64() != Some(fs::metadata(&image).ok()?.len())
        || !data["name"].is_string()
        || !data["architectures"].is_array()
        || !data["targets"].is_array()
        || !data["dependencies"].is_array()
    {
        return None;
    }
    if !data["icon"]
        .as_str()
        .is_some_and(|s| s.starts_with("data:image/png;base64,"))
    {
        data["icon"] = json!("");
    }
    data["path"] = json!(image);
    data["compatible"] = json!(false);
    Some(data)
}
fn import(path: &Path) -> Reply {
    let _guard = CHANGES.try_lock().map_err(|_| "资料库正在执行另一项操作")?;
    if !dmg(path) {
        return Err("请选择本地磁盘上的 .dmg 文件，不支持链接和网络路径".into());
    }
    let lib = library()?;
    let source = path.canonicalize().map_err(|e| e.to_string())?;
    if source.starts_with(lib.canonicalize().map_err(|e| e.to_string())?) {
        return Err("请选择资料库以外的原始镜像".into());
    }
    let mut source = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .open(path)
        .map_err(|e| e.to_string())?;
    let size = source.metadata().map_err(|e| e.to_string())?.len();
    if size == 0 || size > 16 * 1024 * 1024 * 1024 {
        return Err("支持的镜像大小为 1 字节至 16 GB".into());
    }
    let id = digest(&mut source)?;
    if let Some(record) = record(&lib, &id) {
        return Ok(record);
    }
    let mut data = inspect(path)?;
    let dest = lib.join(format!("{id}.dmg"));
    let meta = lib.join(format!("{id}.json"));
    data["library"] = json!(OWNER);
    data["id"] = json!(id);
    data["file"] = json!(path.file_name().unwrap_or_default().to_string_lossy());
    data["size"] = json!(size);
    data["path"] = json!(dest);
    let bytes = serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?;
    source.rewind().map_err(|e| e.to_string())?;
    // Only touch files this import created; never replace any existing file.
    let mut copy = File::create_new(&dest).map_err(|e| format!("无法新建镜像副本 · {e}"))?;
    let result = (|| -> io::Result<()> {
        if io::copy(&mut source, &mut copy)? != size {
            return Err(io::Error::other("镜像长度改变"));
        }
        copy.sync_all()?;
        let mut f = File::create_new(&meta)?;
        if let Err(e) = f.write_all(&bytes).and_then(|_| f.sync_all()) {
            drop(f);
            let _ = fs::remove_file(&meta);
            return Err(e);
        }
        Ok(())
    })();
    drop(copy);
    if let Err(e) = result {
        let _ = fs::remove_file(&dest);
        return Err(e.to_string());
    }
    Ok(data)
}
fn remove(data: &Value) -> Reply {
    let _guard = CHANGES.try_lock().map_err(|_| "资料库正在执行另一项操作")?;
    let id = data["id"]
        .as_str()
        .filter(|s| valid(s))
        .ok_or("无效的镜像编号")?;
    if data["confirm"] != true {
        return Err("请先确认移除资料库副本".into());
    }
    let lib = library()?;
    record(&lib, id).ok_or("未找到匹配的资料库副本")?;
    let image = lib.join(format!("{id}.dmg"));
    let mut file = File::open(&image).map_err(|e| e.to_string())?;
    if digest(&mut file)? != id {
        return Err("副本已被修改，已取消移除".into());
    }
    drop(file);
    fs::remove_file(&image).map_err(|e| e.to_string())?;
    fs::remove_file(lib.join(format!("{id}.json"))).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}
fn choose() -> Reply {
    let mut path = vec![0u16; 32768];
    use std::os::windows::ffi::OsStrExt;
    let start: Vec<_> = crate::finder::library_dir("downloads")?
        .as_os_str()
        .encode_wide()
        .chain([0])
        .collect();
    unsafe {
        let owner = GetForegroundWindow();
        let mut pid = 0;
        GetWindowThreadProcessId(owner, &mut pid);
        let mut ofn = OPENFILENAMEW {
            lStructSize: size_of::<OPENFILENAMEW>() as u32,
            hwndOwner: if pid == std::process::id() {
                owner
            } else {
                null_mut()
            },
            lpstrFile: path.as_mut_ptr(),
            lpstrInitialDir: start.as_ptr(),
            nMaxFile: path.len() as u32,
            lpstrFilter: windows_sys::w!("Mac 磁盘镜像 (*.dmg)\0*.dmg\0"),
            lpstrTitle: windows_sys::w!("选择 Mac 磁盘镜像"),
            Flags: OFN_EXPLORER
                | OFN_NOCHANGEDIR
                | OFN_FILEMUSTEXIST
                | OFN_PATHMUSTEXIST
                | OFN_NODEREFERENCELINKS,
            ..Default::default()
        };
        if GetOpenFileNameW(&mut ofn) == 0 {
            return if CommDlgExtendedError() == 0 {
                Ok(Value::Null)
            } else {
                Err("无法打开选择对话框".into())
            };
        }
    }
    let n = path.iter().position(|v| *v == 0).ok_or("路径过长")?;
    Ok(json!(String::from_utf16_lossy(&path[..n])))
}

// Reserve and cancel on the ordered IPC thread. Even if the worker has not
// started yet, closing the library can immediately cancel the reservation.
pub fn dispatch(action: String, data: Value, finish: impl FnOnce(Reply) + Send + 'static) {
    match action.as_str() {
        "mac.stop" => finish(runtime::stop(&data)),
        "mac.selfcheck" | "mac.trial" => match runtime::reserve(&action, &data) {
            Ok(ticket) => {
                thread::spawn(move || finish(ticket.execute()));
            }
            Err(error) => finish(Err(error)),
        },
        _ => {
            thread::spawn(move || finish(handle(&action, &data)));
        }
    }
}
fn handle(action: &str, data: &Value) -> Reply {
    match action {
        "mac.choose" => choose(),
        "mac.runtime" => runtime::status(),
        "mac.discover" => {
            let mut rows = vec![];
            for key in ["desktop", "downloads"] {
                let dir = crate::finder::library_dir(key)?;
                if !local(&dir) {
                    continue;
                }
                let entries = fs::read_dir(dir).map_err(|e| e.to_string())?;
                rows.extend(entries.flatten().filter_map(|e|{
                    let p=e.path();
                    if !dmg(&p){return None;}
                    Some(json!({"path":p,"file":e.file_name().to_string_lossy(),"size":e.metadata().ok()?.len()}))
                }));
            }
            Ok(Value::Array(rows))
        }
        "mac.import" => import(Path::new(data["path"].as_str().ok_or("请选择镜像")?)),
        "mac.list" => {
            let lib = library()?;
            let entries = fs::read_dir(&lib).map_err(|e| e.to_string())?;
            let mut rows: Vec<_> = entries
                .flatten()
                .filter_map(|e| {
                    let file = e.file_name();
                    let id = file.to_str()?.strip_suffix(".json")?;
                    record(&lib, id)
                })
                .collect();
            rows.sort_by_cached_key(|r| r["name"].as_str().unwrap_or_default().to_lowercase());
            Ok(Value::Array(rows))
        }
        "mac.remove" => remove(data),
        _ => Err("未知资料库操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_root_bundle() {
        assert!(root_plist(r"QQ\QQ.app\Contents\Info.plist"));
        assert!(root_plist(r"QQ.app\Contents\Info.plist"));
        assert!(!root_plist(r"QQ.app\Helper.app\Contents\Info.plist"));
        assert!(!root_plist(r"..\QQ.app\Contents\Info.plist"));
        assert!(!root_plist(
            r"QQ\QQ.app\Contents\Frameworks\Helper.app\Contents\Info.plist"
        ));
        assert!(!leaf("../x"));
        assert!(!leaf("x:ads"));
        assert!(!leaf("@list"));
        assert!(!valid("../original.dmg"));
    }
    #[test]
    fn truncated_binary_is_rejected() {
        assert!(macho(&[0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 1]).is_none());
        assert!(macho(b"MZ").is_none());
        assert_eq!(version(0x000c0201), "12.2.1");
    }
}
