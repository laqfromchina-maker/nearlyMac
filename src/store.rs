//! Trusted desktop-only WinGet integration. No shell, PATH search, source writes,
//! downloads in discovery, agreement switches or changes without a reviewed offer.
use serde_json::{json, Value};
use std::{
    fs::OpenOptions,
    io::Read,
    os::windows::{fs::OpenOptionsExt, io::AsRawHandle, process::CommandExt},
    path::PathBuf,
    process::{Command, Stdio},
    ptr::null_mut,
    sync::{
        atomic::{AtomicU64, AtomicUsize, Ordering},
        mpsc, Mutex, MutexGuard,
    },
    thread,
    time::{Duration, Instant},
};
use unicode_width::UnicodeWidthStr;
use windows::Win32::UI::Shell::{FOLDERID_LocalAppData, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
use windows_sys::Win32::{
    Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT,
    System::{
        Com::CoTaskMemFree, Ioctl::FSCTL_GET_REPARSE_POINT,
        SystemServices::IO_REPARSE_TAG_APPEXECLINK, Threading::CREATE_NO_WINDOW,
        IO::DeviceIoControl,
    },
};

type Reply = Result<Value, String>;
const SOURCE: &str = "https://cdn.winget.microsoft.com/cache";
const FAMILY: &str = "Microsoft.Winget.Source_8wekyb3d8bbwe";
const MISSING: &str =
    "未检测到可用的 WinGet。请在 Microsoft Store 安装或更新“应用安装程序”，并检查应用执行别名。";
const OFFLINE:&str="未能确认微软官方 winget 源。请在 Windows 中检查 WinGet 来源及网络。商店不会自动添加或修改来源。";
const AGAIN: &str = "核对信息已失效，请重新查看应用详情。";
const MAX_OUTPUT: usize = 4 * 1024 * 1024;
static NEXT: AtomicU64 = AtomicU64::new(1);
static READERS: AtomicUsize = AtomicUsize::new(0);
static OFFER: Mutex<Option<Offer>> = Mutex::new(None);
static REVIEW: Mutex<Option<Offer>> = Mutex::new(None);
static TASK: Mutex<Option<Task>> = Mutex::new(None);
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

// Resolve only Windows' registered alias for the App Installer package. Do not
// follow ordinary files, symlinks, renamed executables or a user-supplied path.
fn local_app_data() -> Result<PathBuf, String> {
    unsafe {
        let p = SHGetKnownFolderPath(&FOLDERID_LocalAppData, KF_FLAG_DEFAULT, None)
            .map_err(|_| MISSING)?;
        let s = p.to_string().map_err(|_| MISSING);
        CoTaskMemFree(p.0.cast());
        Ok(PathBuf::from(s?))
    }
}
pub(crate) fn winget() -> Result<PathBuf, String> {
    let path = local_app_data()?.join(r"Microsoft\WindowsApps\winget.exe");
    let file = OpenOptions::new()
        .access_mode(0)
        .read(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(&path)
        .map_err(|_| MISSING)?;
    let mut buffer = [0u8; 16384];
    let mut bytes = 0;
    let ok = unsafe {
        DeviceIoControl(
            file.as_raw_handle(),
            FSCTL_GET_REPARSE_POINT,
            null_mut(),
            0,
            buffer.as_mut_ptr().cast(),
            buffer.len() as u32,
            &mut bytes,
            null_mut(),
        )
    };
    if ok == 0
        || bytes < 16
        || bytes as usize > buffer.len()
        || u32::from_le_bytes(buffer[..4].try_into().unwrap()) != IO_REPARSE_TAG_APPEXECLINK
    {
        return Err(MISSING.into());
    }
    let body: Vec<u16> = buffer[12..bytes as usize]
        .chunks_exact(2)
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
        .collect();
    if !body.split(|x| *x == 0).any(|s| {
        String::from_utf16_lossy(s)
            .eq_ignore_ascii_case("Microsoft.DesktopAppInstaller_8wekyb3d8bbwe")
    }) {
        return Err(MISSING.into());
    }
    Ok(path)
}

struct Output {
    code: u32,
    text: String,
}
impl Output {
    fn checked(self) -> Result<String, String> {
        if self.code == 0 {
            Ok(self.text)
        } else {
            Err(report(&self))
        }
    }
    fn empty(&self) -> bool {
        self.code == 0x8A150014
            || self.text.lines().any(|l| {
                let lower = l.trim().to_ascii_lowercase();
                [
                    "no package found matching",
                    "no installed package found",
                    "找不到与输入条件匹配",
                    "没有找到与输入条件匹配",
                    "未找到与输入条件匹配",
                ]
                .iter()
                .any(|s| lower.starts_with(s))
            })
    }
}
fn report(out: &Output) -> String {
    let lower = out.text.to_ascii_lowercase();
    let msg = if lower.contains("agreement") || lower.contains("协议") || lower.contains("条款")
    {
        "此操作需要在 WinGet 中阅读并确认协议，商店无法代为接受。"
    } else if lower.contains("no applicable installer") || lower.contains("适用的安装程序") {
        "找不到适用于此安装范围或系统的安装包。请检查设备架构或手动选择其他范围。"
    } else if lower.contains("not recognized")
        || lower.contains("无法识别")
        || lower.contains("参数无效")
    {
        "此版本的 WinGet 不支持所需选项。请更新 Windows 应用安装程序。"
    } else if lower.contains("cancel") || lower.contains("取消") {
        "WinGet 报告操作已取消。"
    } else if lower.contains("hash") || lower.contains("哈希") {
        "安装包校验失败。请勿绕过校验。"
    } else if lower.contains("no applicable upgrade") || lower.contains("没有可用的升级") {
        "未找到可用更新。请刷新已安装列表。"
    } else if out.empty() {
        "WinGet 未找到匹配的程序包或版本。"
    } else {
        "WinGet 未完成此操作。请检查网络、可用来源、权限和安装程序。"
    };
    format!("{msg}（0x{:08X}）", out.code)
}

// WinGet emits carriage returns, transient spinners and sometimes ANSI control
// sequences on redirected handles. Never render its output as HTML or a log.
fn clean(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars();
    while let Some(c) = chars.next() {
        match c {
            '\u{1b}' => match chars.next() {
                Some('[') => {
                    for t in chars.by_ref() {
                        if ('@'..='~').contains(&t) {
                            break;
                        }
                    }
                }
                Some(']') => {
                    for t in chars.by_ref() {
                        if t == '\x07' || t == '\x1b' {
                            break;
                        }
                    }
                }
                _ => {}
            },
            '\r' | '\n' => {
                if !out.ends_with('\n') {
                    out.push('\n')
                }
            }
            '\t' => out.push(' '),
            '\u{feff}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' => {}
            c if !c.is_control() => out.push(c),
            _ => {}
        }
    }
    out
}

fn read_pipe(mut pipe: impl Read + Send + 'static, tx: mpsc::SyncSender<Vec<u8>>) {
    thread::spawn(move || {
        let mut buf = [0u8; 8192];
        while let Ok(n) = pipe.read(&mut buf) {
            if n == 0 || tx.send(buf[..n].to_vec()).is_err() {
                break;
            }
        }
    });
}
fn command(args: &[&str], job: Option<u64>) -> Result<Output, String> {
    let exe = winget()?;
    let mut child = Command::new(&exe)
        .args(args)
        .current_dir(exe.parent().unwrap())
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| MISSING)?;
    let (tx, rx) = mpsc::sync_channel(64);
    read_pipe(child.stdout.take().unwrap(), tx.clone());
    read_pipe(child.stderr.take().unwrap(), tx);
    let start = Instant::now();
    let mut bytes = Vec::new();
    let mut progress = String::new();
    let mut done = None;
    let mut eof = false;
    loop {
        let chunk = if !eof {
            match rx.recv_timeout(Duration::from_millis(100)) {
                Ok(chunk) => Some(chunk),
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    eof = true;
                    None
                }
                _ => None,
            }
        } else {
            thread::sleep(Duration::from_millis(60));
            None
        };
        if let Some(chunk) = chunk {
            if let Some(id) = job {
                progress.push_str(&String::from_utf8_lossy(&chunk));
                if let Some(cut) = progress.rfind(['\r', '\n']) {
                    let lines = clean(&progress[..=cut]);
                    progress.drain(..=cut);
                    update_progress(id, &lines);
                }
                if progress.len() > 16384 {
                    progress.clear();
                }
            }
            if bytes.len() + chunk.len() > MAX_OUTPUT {
                if job.is_none() {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("结果太长，请缩小查询范围。".into());
                }
                bytes.drain(..MAX_OUTPUT / 2);
            }
            bytes.extend_from_slice(&chunk);
        }
        if done.is_none() {
            if let Some(status) = child
                .try_wait()
                .map_err(|_| "无法读取 WinGet 的运行状态。")?
            {
                done = Some((status.code().unwrap_or(-1) as u32, Instant::now()));
            } else if job.is_some_and(cancelled) {
                // Stop only this child WinGet process, never an installer or
                // another application. An independent installer may continue.
                if child.kill().is_ok() {
                    let _ = child.wait();
                    return Err(
                        "已停止 WinGet。独立安装器可能仍在运行，请检查安装窗口与已安装列表。"
                            .into(),
                    );
                }
            } else if job.is_none() && start.elapsed() > Duration::from_secs(60) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("WinGet 查询超时，请检查网络后重试。".into());
            }
        }
        if let Some((code, since)) = done {
            if eof || since.elapsed() > Duration::from_secs(2) {
                return Ok(Output {
                    code,
                    text: clean(&String::from_utf8_lossy(&bytes)),
                });
            }
        }
    }
}

fn official(s: &str) -> bool {
    let field = |labels: &[&str], expected: &str| {
        s.lines().any(|l| {
            let mut row = l.split_whitespace();
            row.next().is_some_and(|k| labels.contains(&k))
                && row.next().is_some_and(|v| v.eq_ignore_ascii_case(expected))
                && row.next().is_none()
        })
    };
    field(&["Name", "名称", "名稱"], "winget")
        && field(&["Argument", "参数", "引數"], SOURCE)
        && field(&["Type", "类型", "類型"], "Microsoft.PreIndexed.Package")
        && field(
            &["Identifier", "标识符", "識別碼", "Data", "数据", "資料"],
            FAMILY,
        )
}
fn verify() -> Result<(), String> {
    let out = command(
        &[
            "source",
            "list",
            "--name",
            "winget",
            "--disable-interactivity",
        ],
        None,
    )?;
    if out.code == 0 && official(&out.text) {
        return Ok(());
    }
    // New versions provide locale-independent JSON. Older versions can still
    // use the verified English and Chinese source metadata above.
    let out = command(
        &[
            "source",
            "export",
            "--name",
            "winget",
            "--disable-interactivity",
        ],
        None,
    )?;
    if out.code == 0
        && out.text.lines().any(|line| {
            serde_json::from_str::<Value>(line).is_ok_and(|v| {
                v["Name"] == "winget"
                    && v["Arg"] == SOURCE
                    && v["Type"] == "Microsoft.PreIndexed.Package"
                    && v["Identifier"] == FAMILY
            })
        })
    {
        return Ok(());
    }
    Err(OFFLINE.into())
}
fn query(mut args: Vec<&str>) -> Result<Output, String> {
    args.extend(["--source", "winget", "--disable-interactivity"]);
    // Keep headings deterministic on non-Chinese/English Windows versions.
    // Older builds don't recognize --output-locale, so probe first.
    static LOCALE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    if *LOCALE.get_or_init(|| {
        command(&["--help"], None).is_ok_and(|o| o.code == 0 && o.text.contains("--output-locale"))
    }) {
        args.extend(["--output-locale", "en-US"]);
    }
    command(&args, None)
}
fn key(s: &str) -> bool {
    s.len() <= 128
        && s.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && s.contains('.')
        && !s.contains("..")
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-+".contains(&b))
}
fn version(s: &str) -> bool {
    s.len() <= 128
        && s.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-+".contains(&b))
        && !matches!(
            s.to_ascii_lowercase().as_str(),
            "unknown" | "latest" | "n/a"
        )
        && !s.contains("...")
}
fn search_term(s: &str) -> bool {
    !s.is_empty()
        && s.chars().count() <= 96
        && !s.starts_with('-')
        && s.chars()
            .all(|c| c.is_alphanumeric() || " ._+-#()".contains(c))
}

// Column offsets are terminal cells, not UTF-8 bytes or UTF-16 code units.
// Keep rows with truncated identifiers visible but never make them actionable.
fn table(text: &str, installed: bool) -> Result<Vec<Value>, String> {
    let mut rows = Vec::new();
    let mut headers: Vec<(usize, &str)> = Vec::new();
    let mut in_table = false;
    for line in text.lines() {
        let line = line.trim_start();
        let mut words = line.split_whitespace();
        if matches!(words.next(), Some("Name" | "名称" | "名稱"))
            && matches!(words.next(), Some("Id" | "ID" | "識別碼"))
        {
            let mut cols = Vec::new();
            for label in line.split_whitespace() {
                let name = match label {
                    "Name" | "名称" | "名稱" => "name",
                    "Id" | "ID" | "識別碼" => "id",
                    "Version" | "版本" => "version",
                    "Available" | "可用" | "可用版本" => "available",
                    _ => "skip",
                };
                let idx = label.as_ptr() as usize - line.as_ptr() as usize;
                cols.push((line[..idx].width(), name));
            }
            if cols.get(2).is_some_and(|x| x.1 == "version") {
                headers = cols;
                in_table = false;
            }
            continue;
        }
        if headers.is_empty() {
            continue;
        }
        if line.starts_with("----") {
            in_table = true;
            continue;
        }
        if !in_table || line.trim().is_empty() {
            continue;
        }
        let mut item = json!({"name":"","id":"","version":"","available":"","source":"winget"});
        let mut positions = Vec::with_capacity(headers.len() + 1);
        let mut width = 0;
        for (byte, c) in line.char_indices() {
            while headers
                .get(positions.len())
                .is_some_and(|(x, _)| *x <= width)
            {
                positions.push(byte)
            }
            width += unicode_width::UnicodeWidthChar::width(c).unwrap_or(0);
        }
        positions.resize(headers.len() + 1, line.len());
        for (i, (_, label)) in headers.iter().enumerate() {
            if *label != "skip" {
                item[*label] = json!(line[positions[i]..positions[i + 1]].trim())
            }
        }
        let id = item["id"].as_str().unwrap_or("");
        if item["name"] == ""
            || id.is_empty()
            || item["version"] == ""
            || (!key(id) && !id.ends_with('…') && !id.ends_with("..."))
        {
            continue;
        }
        item["usable"] = json!(key(id));
        item["installed"] = json!(installed);
        rows.push(item);
    }
    if rows.is_empty() {
        return Err("未能可靠解析 WinGet 列表。请更新 Windows 应用安装程序后重试。".into());
    }
    Ok(rows)
}

fn packages(args: Vec<&str>, installed: bool) -> Result<Vec<Value>, String> {
    let out = query(args)?;
    if out.empty() {
        return Ok(Vec::new());
    }
    table(&out.checked()?, installed)
}
fn local(id: &str, scope: Option<&str>) -> Result<Option<Value>, String> {
    let mut args = vec!["list", "--id", id, "--exact"];
    if let Some(scope) = scope {
        args.extend(["--scope", scope]);
    }
    let mut rows = packages(args, true)?;
    if rows.is_empty() {
        return Ok(None);
    }
    if rows.len() != 1
        || !rows[0]["id"]
            .as_str()
            .unwrap_or("")
            .eq_ignore_ascii_case(id)
    {
        return Err("本机有多个或无法明确识别的版本。请在 WinGet 中核实。".into());
    }
    Ok(rows.pop())
}

fn show_info(text: &str, id: &str) -> Reply {
    let mut v = json!({"id":id,"source":"winget"});
    let suffix = format!("[{id}]");
    let mut description = false;
    for line in text.lines() {
        let t = line.trim();
        if v["name"].is_null() {
            if let Some(name) = t.strip_suffix(&suffix) {
                if let Some(name) = ["Found ", "已找到 ", "找到 ", "已找到"]
                    .iter()
                    .find_map(|prefix| name.strip_prefix(prefix))
                {
                    v["name"] = json!(name.trim());
                }
            }
            continue;
        }
        if description && line.starts_with("  ") {
            let mut old = v["description"].as_str().unwrap_or("").to_string();
            if old.len() < 3000 {
                old.push('\n');
                old.extend(t.chars().take(1000));
                v["description"] = json!(old);
            }
            continue;
        }
        description = false;
        let Some((key, value)) = t.split_once([':', '：']) else {
            continue;
        };
        let field = match key.trim().to_ascii_lowercase().as_str() {
            "version" | "版本" => "version",
            "publisher" | "发布者" | "發行者" => "publisher",
            "homepage" | "主页" | "首頁" => "homepage",
            "description" | "描述" | "說明" => {
                description = true;
                "description"
            }
            "license" | "许可证" | "授權" => "license",
            "license url" | "许可证 url" | "授權 url" => "licenseUrl",
            "release date" | "发布日期" | "發行日期" => "date",
            "installer type" | "安装程序类型" | "安裝程式類型" => "type",
            "installer url" | "安装程序 url" | "安裝程式 url" => "url",
            "installer sha256" | "安装程序 sha256" | "安裝程式 sha256" => "hash",
            _ => continue,
        };
        if v[field].is_null() {
            v[field] = json!(value.trim().chars().take(3000).collect::<String>());
        }
    }
    if v["name"].is_null() || v["version"].is_null() {
        return Err("无法核实 WinGet 返回的包 ID 或版本。请刷新后重试。".into());
    }
    Ok(v)
}

fn show(id: &str, pin: Option<&str>, scope: Option<&str>) -> Reply {
    let mut args = vec!["show", "--id", id, "--exact"];
    if let Some(v) = pin {
        args.extend(["--version", v]);
    }
    if let Some(s) = scope {
        args.extend(["--scope", s]);
    }
    let info = show_info(&query(args)?.checked()?, id)?;
    if pin.is_some_and(|v| info["version"] != v) {
        return Err(AGAIN.into());
    }
    Ok(info)
}

#[derive(Clone)]
struct Offer {
    serial: u64,
    at: Instant,
    id: String,
    name: String,
    version: String,
    scope: String,
    installed: Option<String>,
    meta: Value,
}
impl Offer {
    fn operation(&self) -> &'static str {
        if self.installed.is_some() {
            "upgrade"
        } else {
            "install"
        }
    }
    fn current(&self, v: &Value) -> bool {
        self.at.elapsed() < Duration::from_secs(300) && v["ticket"] == self.serial
    }
    fn matches(&self, v: &Value) -> bool {
        self.current(v)
            && v["confirmed"] == true
            && v["id"] == self.id
            && v["source"] == "winget"
            && v["version"] == self.version
            && v["scope"] == self.scope
            && v["operation"] == self.operation()
            && matches!(self.scope.as_str(), "user" | "machine")
    }
    fn args(&self) -> Vec<&str> {
        let mut args = vec![
            self.operation(),
            "--id",
            &self.id,
            "--exact",
            "--version",
            &self.version,
            "--source",
            "winget",
            "--scope",
            &self.scope,
            "--interactive",
            "--disable-interactivity",
        ];
        if self.installed.is_none() {
            args.push("--no-upgrade")
        }
        args
    }
}

fn details(v: &Value) -> Reply {
    let serial = NEXT.fetch_add(1, Ordering::Relaxed);
    let id = v["id"]
        .as_str()
        .filter(|s| key(s))
        .ok_or("无效或被截断的包 ID，请通过完整 ID 搜索。")?;
    let installed = local(id, None)?;
    let available = installed
        .as_ref()
        .and_then(|i| i["available"].as_str())
        .filter(|s| version(s));
    let mut info = show(id, available, None)?;
    let ver = info["version"].as_str().unwrap_or("").to_string();
    let old = installed
        .as_ref()
        .and_then(|i| i["version"].as_str())
        .map(str::to_string);
    info["installedVersion"] = json!(old);
    if let Some(record) = history().get(id) {
        if let Some(row) = &installed {
            let scoped = local(id, record["scope"].as_str()).ok().flatten();
            info["history"] = scoped_record(row, record, scoped.as_ref());
        } else {
            // A receipt is still useful when inspecting an app after uninstall.
            // Do not turn it into a live installation or an upgrade offer.
            let mut past = record.clone();
            past["absent"] = json!(true);
            past["matched"] = json!(false);
            info["history"] = past;
        }
    }
    if !version(&ver) {
        info["blocked"] = json!("WinGet 未提供可固定的版本，本次仅展示详情。");
    } else if old.is_some() && available.is_none() {
        info["blocked"] = json!("本机已有此应用，WinGet 当前没有可核对的更新。");
    } else {
        let offer = Offer {
            serial,
            at: Instant::now(),
            id: id.to_string(),
            name: info["name"].as_str().unwrap_or(id).to_string(),
            version: ver,
            scope: String::new(),
            installed: old,
            meta: Value::Null,
        };
        info["operation"] = json!(offer.operation());
        info["ticket"] = json!(offer.serial);
        let mut current = lock(&OFFER);
        if current.as_ref().is_none_or(|o| o.serial < offer.serial) {
            *current = Some(offer);
        }
    }
    Ok(info)
}

fn review(v: &Value) -> Reply {
    let scope = v["scope"]
        .as_str()
        .filter(|s| matches!(*s, "user" | "machine"))
        .ok_or("请选择安装范围")?;
    let mut offer = lock(&OFFER)
        .as_ref()
        .filter(|o| o.current(v) && o.scope.is_empty())
        .cloned()
        .ok_or(AGAIN)?;
    if let Some(old) = &offer.installed {
        if !local(&offer.id, Some(scope))?.is_some_and(|row| row["version"] == *old) {
            return Err("所选范围内未检测到相同的已安装版本，请核实原安装范围。".into());
        }
    }
    let mut info = show(&offer.id, Some(&offer.version), Some(scope))?;
    let url = info["url"]
        .as_str()
        .and_then(|s| url::Url::parse(s).ok())
        .filter(|url| {
            url.scheme() == "https"
                && url.has_host()
                && url.username().is_empty()
                && url.password().is_none()
        });
    if url.is_none()
        || !info["hash"]
            .as_str()
            .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err(
            "此范围没有适用且可核实 HTTPS 地址及 SHA-256 的安装程序。可手动尝试其他范围。".into(),
        );
    }
    let slot = lock(&OFFER);
    if !slot.as_ref().is_some_and(|o| o.current(v)) {
        return Err(AGAIN.into());
    }
    offer.serial = NEXT.fetch_add(1, Ordering::Relaxed);
    offer.scope = scope.to_owned();
    offer.at = Instant::now();
    offer.meta = info.clone();
    info["scope"] = json!(scope);
    info["ticket"] = json!(offer.serial);
    info["operation"] = json!(offer.operation());
    info["installedVersion"] = json!(offer.installed);
    *lock(&REVIEW) = Some(offer);
    Ok(info)
}

// Installation receipts are historical evidence only. A matching live WinGet
// row is required before attaching a receipt to an installed application.
fn ledger(create: bool) -> Result<PathBuf, String> {
    use std::{fs, os::windows::fs::MetadataExt};
    let mut path = local_app_data()?;
    for folder in ["LumaDesktop", "StoreHistory"] {
        path.push(folder);
        if create {
            if let Err(e) = fs::create_dir(&path) {
                if e.kind() != std::io::ErrorKind::AlreadyExists {
                    return Err("不能创建安装记录目录".into());
                }
            }
        }
        let m = fs::symlink_metadata(&path).map_err(|_| "无法读取安装记录目录")?;
        if !m.is_dir() || m.file_attributes() & 0x400 != 0 {
            return Err("检测到不支持的目录链接".into());
        }
    }
    path.push("installed.jsonl");
    Ok(path)
}
fn receipts() -> Vec<Value> {
    ledger(false).map(|p| read_ledger(&p)).unwrap_or_default()
}
fn read_ledger(path: &std::path::Path) -> Vec<Value> {
    use std::io::{BufRead, BufReader};
    let mut all = Vec::new();
    let Ok(file) = OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
    else {
        return all;
    };
    if !file
        .metadata()
        .is_ok_and(|meta| meta.is_file() && meta.len() <= MAX_OUTPUT as u64)
    {
        return all;
    }
    // A truncated or invalid UTF-8 entry must not hide intact later receipts.
    for line in BufReader::new(file.take(MAX_OUTPUT as u64))
        .split(b'\n')
        .map_while(Result::ok)
    {
        if line.is_empty() || line.len() > 16384 {
            continue;
        }
        let Ok(mut v) = serde_json::from_slice::<Value>(&line) else {
            continue;
        };
        if v["id"].as_str().is_some_and(key)
            && v["source"] == "winget"
            && v["version"].as_str().is_some_and(version)
            && matches!(v["scope"].as_str(), Some("user" | "machine"))
            && matches!(v["operation"].as_str(), Some("install" | "upgrade"))
            && v["managed"].is_boolean()
            && v["time"].as_u64().is_some_and(|t| t <= 8_640_000_000_000)
        {
            // Status flags are calculated from the live inventory only.
            if let Some(object) = v.as_object_mut() {
                object.retain(|field, _| {
                    matches!(
                        field.as_str(),
                        "id" | "name"
                            | "publisher"
                            | "source"
                            | "version"
                            | "previous"
                            | "installer"
                            | "hash"
                            | "scope"
                            | "time"
                            | "managed"
                            | "installedAt"
                            | "operation"
                    )
                });
            }
            all.push(v);
        }
    }
    all
}
fn history() -> std::collections::BTreeMap<String, Value> {
    receipts()
        .into_iter()
        .map(|v| (v["id"].as_str().unwrap_or("").to_string(), v))
        .collect()
}
fn receipt(offer: &Offer, previous: Option<&Value>, time: u64) -> Value {
    let inherited = previous.filter(|prior| {
        prior["id"] == offer.id
            && prior["scope"] == offer.scope
            && prior["version"] == json!(offer.installed)
            && prior["managed"] == true
    });
    let managed = offer.operation() == "install" || inherited.is_some();
    let first = if managed {
        Some(
            inherited
                .and_then(|v| v["installedAt"].as_u64())
                .unwrap_or(time),
        )
    } else {
        None
    };
    let short = |s: &str| s.chars().take(128).collect::<String>();
    json!({"id":offer.id,"name":short(&offer.name),"version":offer.version,"operation":offer.operation(),"source":"winget",
        "previous":offer.installed,"publisher":offer.meta["publisher"].as_str().map(short),
        "hash":offer.meta["hash"].as_str().filter(|h|h.len()==64&&h.bytes().all(|b|b.is_ascii_hexdigit())),
        "installer":offer.meta["type"].as_str().map(short),
        "scope":offer.scope,"time":time,"managed":managed,"installedAt":first})
}
fn record(offer: &Offer) -> Result<(), String> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let line = receipt(offer, history().get(&offer.id), now);
    append_receipt(&ledger(true)?, &line)
}
fn append_receipt(path: &std::path::Path, line: &Value) -> Result<(), String> {
    use std::io::{Read, Seek, SeekFrom, Write};
    let mut file = OpenOptions::new()
        .read(true)
        .append(true)
        .create(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .map_err(|_| "无法写入安装记录")?;
    let meta = file.metadata().map_err(|_| "无法读取安装记录")?;
    if !meta.is_file() {
        return Err("安装记录不可用".into());
    }
    let mut tail = [b'\n'];
    if meta.len() != 0 {
        file.seek(SeekFrom::End(-1))
            .and_then(|_| file.read_exact(&mut tail))
            .map_err(|_| "无法读取安装记录末尾")?;
    }
    // A previous power loss might have left a partial final line.
    let prefix = if tail[0] == b'\n' { "" } else { "\n" };
    let entry = format!("{prefix}{line}\n");
    if meta.len().saturating_add(entry.len() as u64) > MAX_OUTPUT as u64 {
        return Err("安装记录已满".into());
    }
    file.write_all(entry.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|_| "无法保存记录".to_string())
}
fn scoped_record(row: &Value, record: &Value, scoped: Option<&Value>) -> Value {
    if row["id"] != record["id"] {
        return Value::Null;
    }
    let mut result = record.clone();
    let confirmed = scoped.is_some_and(|s| s["id"] == row["id"] && s["version"] == row["version"]);
    result["matched"] = json!(confirmed && row["version"] == record["version"]);
    result
}
fn annotate_scope(
    rows: &mut [Value],
    records: &std::collections::BTreeMap<String, Value>,
    scope: &str,
    scoped: &[Value],
) {
    let mut counts = std::collections::BTreeMap::new();
    for row in rows.iter() {
        if let Some(id) = row["id"].as_str() {
            *counts.entry(id.to_ascii_lowercase()).or_insert(0usize) += 1;
        }
    }
    for row in rows {
        let Some(id) = row["id"].as_str() else {
            continue;
        };
        let Some(record) = records.get(id).filter(|rec| rec["scope"] == scope) else {
            continue;
        };
        // The unscoped WinGet table may report several versions or two installations
        // with the same version. Never attach a successful origin to an arbitrary row.
        let mut candidates = scoped.iter().filter(|r| r["id"] == row["id"]);
        let first = candidates.next();
        let ambiguous = counts[&id.to_ascii_lowercase()] > 1 || candidates.next().is_some();
        let mut history = scoped_record(row, record, if ambiguous { None } else { first });
        if ambiguous {
            history["ambiguous"] = json!(true);
        }
        row["history"] = history;
    }
}
fn list() -> Reply {
    let mut rows = packages(vec!["list"], true)?;
    let records = history();
    // WinGet's normal list has no scope column. Recheck only scopes that
    // contain a previous receipt for a currently visible package.
    for scope in ["user", "machine"] {
        let receipt_for = |row: &Value| {
            row["id"]
                .as_str()
                .and_then(|id| records.get(id))
                .filter(|rec| rec["scope"] == scope)
        };
        if !rows.iter().any(|r| receipt_for(r).is_some()) {
            continue;
        }
        let scoped = packages(vec!["list", "--scope", scope], true).unwrap_or_default();
        annotate_scope(&mut rows, &records, scope, &scoped);
    }
    Ok(Value::Array(rows))
}

struct Task {
    id: u64,
    info: Value,
    stop: bool,
    done: bool,
}
fn cancelled(id: u64) -> bool {
    lock(&TASK)
        .as_ref()
        .is_some_and(|job| job.id == id && job.stop && !job.done)
}
fn phase(id: u64, message: &str) {
    if let Some(job) = lock(&TASK).as_mut().filter(|job| job.id == id && !job.done) {
        job.info["message"] = json!(message);
        job.info["percent"] = Value::Null;
    }
}
fn progress_line(line: &str) -> Option<(&'static str, Option<u8>)> {
    let s = line.trim().to_ascii_lowercase();
    if s.starts_with("starting package install")
        || s.starts_with("正在启动程序包安装")
        || s.starts_with("正在启动包安装")
    {
        Some(("正在运行安装程序，请留意 Windows 确认窗口", None))
    } else if s.contains("verified installer hash") || s.contains("成功验证") {
        Some(("已验证安装包，正在准备安装", None))
    } else if s.starts_with("downloading ") || s.starts_with("正在下载") {
        Some(("正在下载安装包", None))
    } else if let Some((left, right)) = s.rsplit_once('/') {
        fn amount(value: &str) -> Option<f64> {
            let mut pieces = value.split_whitespace().rev();
            let factor = match pieces.next()? {
                "b" => 1.,
                "kb" | "kib" => 1024.,
                "mb" | "mib" => 1048576.,
                "gb" | "gib" => 1073741824.,
                _ => return None,
            };
            let n = pieces.next()?.replace(',', ".").parse::<f64>().ok()? * factor;
            n.is_finite().then_some(n)
        }
        let (part, total) = (amount(left)?, amount(right)?);
        if total <= 0. || part < 0. || part > total {
            return None;
        }
        Some(("WinGet 下载进度", Some((part / total * 100.).floor() as u8)))
    } else if let Some((_, last)) = s.rsplit_once(' ') {
        let number = last.trim_end_matches('%').parse::<u8>().ok()?;
        if last.ends_with('%') && number <= 100 {
            Some(("WinGet 当前步骤", Some(number)))
        } else {
            None
        }
    } else {
        None
    }
}
fn update_progress(id: u64, lines: &str) {
    if let Some((label, percent)) = lines.lines().rev().find_map(progress_line) {
        if let Some(job) = lock(&TASK).as_mut().filter(|job| job.id == id && !job.done) {
            job.info["message"] = json!(label);
            job.info["percent"] = json!(percent);
        }
    }
}
fn perform(offer: &Offer) -> Result<String, String> {
    let job = offer.serial;
    verify()?;
    if cancelled(job) {
        return Err("已取消，尚未运行安装程序。".into());
    }
    let current = local(&offer.id, None)?;
    if current.as_ref().and_then(|x| x["version"].as_str()) != offer.installed.as_deref() {
        return Err("本机版本已变化，请刷新后重新核对。".into());
    }
    if let Some(old) = &offer.installed {
        if !local(&offer.id, Some(&offer.scope))?.is_some_and(|row| row["version"] == *old) {
            return Err("本机安装范围已变化，请刷新后重新核对。".into());
        }
    }
    let fresh = show(&offer.id, Some(&offer.version), Some(&offer.scope))?;
    if ["url", "hash", "publisher", "license", "licenseUrl"]
        .iter()
        .any(|k| offer.meta[*k] != fresh[*k])
    {
        return Err("安装包信息已变化，请重新核对。".into());
    }
    if cancelled(job) {
        return Err("已取消，尚未运行安装程序。".into());
    }
    phase(job, "已提交给 WinGet，请留意 Windows 安装窗口");
    let out = command(&offer.args(), Some(job))?;
    out.checked()?;
    if let Some(task) = lock(&TASK).as_mut().filter(|t| t.id == job) {
        task.info["canCancel"] = json!(false);
    }
    phase(job, "WinGet 已返回成功，正在核对本机版本与范围");
    for delay in [0, 2, 4] {
        thread::sleep(Duration::from_secs(delay));
        if local(&offer.id, Some(&offer.scope))
            .ok()
            .flatten()
            .is_some_and(|row| row["version"] == offer.version)
        {
            if let Err(e) = record(offer) {
                return Ok(format!("本机版本已核对。{e}，不会显示商店安装标记。"));
            }
            return Ok(format!(
                "{} {} 已完成，已核实本机版本和安装范围。",
                offer.name, offer.version
            ));
        }
    }
    Err(
        "WinGet 已返回成功，但未核实本机版本和安装范围。未写入商店安装标记，请刷新已安装列表。"
            .into(),
    )
}
fn begin(v: &Value) -> Reply {
    let mut current = lock(&TASK);
    if current.as_ref().is_some_and(|job| !job.done) {
        return Err("另一个 WinGet 任务正在进行。".into());
    }
    let mut slot = lock(&REVIEW);
    let offer = slot
        .as_ref()
        .filter(|o| o.matches(v))
        .cloned()
        .ok_or(AGAIN)?;
    let id = offer.serial;
    let info = json!({"job":id,"id":offer.id,"name":offer.name,"source":"winget","version":offer.version,
        "scope":offer.scope,"operation":offer.operation(),"done":false,"message":"正在复核 WinGet 来源和版本","canCancel":true});
    thread::Builder::new()
        .name("nearlyMac-store".into())
        .spawn(move || {
            let result = std::panic::catch_unwind(|| perform(&offer))
                .unwrap_or_else(|_| Err("WinGet 任务意外中断，请刷新后核实。".into()));
            if let Some(job) = lock(&TASK).as_mut().filter(|j| j.id == id) {
                job.done = true;
                job.info["done"] = json!(true);
                job.info["ok"] = json!(result.is_ok());
                job.info["message"] = json!(result.unwrap_or_else(|s| s));
                job.info["percent"] = Value::Null;
                job.info["canCancel"] = json!(false);
            }
        })
        .map_err(|_| "无法启动 WinGet 任务")?;
    *current = Some(Task {
        id,
        info: info.clone(),
        stop: false,
        done: false,
    });
    *slot = None;
    Ok(info)
}
struct Reader;
impl Drop for Reader {
    fn drop(&mut self) {
        READERS.fetch_sub(1, Ordering::Relaxed);
    }
}
pub fn handle(action: &str, v: &Value) -> Reply {
    match action {
        "store.history" => {
            // Read locally, even if WinGet is offline or has been removed.
            return Ok(Value::Array(receipts().into_iter().rev().collect()));
        }
        "store.task" => {
            return Ok(lock(&TASK)
                .as_ref()
                .map(|t| t.info.clone())
                .unwrap_or_default())
        }
        "store.begin" => return begin(v),
        "store.dismiss" => {
            let mut slot = lock(&REVIEW);
            if slot.as_ref().is_some_and(|o| o.current(v)) {
                *slot = None;
            }
            return Ok(Value::Null);
        }
        "store.cancel" => {
            let mut slot = lock(&TASK);
            let task = slot
                .as_mut()
                .filter(|job| v["job"] == job.id && !job.done && job.info["canCancel"] == true)
                .ok_or("这个任务已结束或正在核实结果。")?;
            task.stop = true;
            task.info["canCancel"] = json!(false);
            task.info["stopping"] = json!(true);
            return Ok(task.info.clone());
        }
        "store.status" | "store.search" | "store.list" | "store.detail" | "store.review" => {}
        _ => return Err("未知商店操作。".into()),
    }
    let num = READERS.fetch_add(1, Ordering::Relaxed);
    let _reader = Reader;
    if num >= 5 {
        return Err("同时查询的项目太多，请稍后重试。".into());
    }
    verify()?;
    match action {
        "store.status" => {
            let ver = command(&["--version"], None)?.checked()?;
            Ok(json!({"version":ver.trim(),"source":"winget","url":SOURCE}))
        }
        "store.search" => {
            let q = v["query"]
                .as_str()
                .map(str::trim)
                .filter(|s| search_term(s))
                .ok_or("请输入应用名、关键词或包 ID，最多 96 个字符。")?;
            let result = packages(vec!["search", "--query", q, "--count", "75"], false)?;
            Ok(Value::Array(result))
        }
        "store.list" => list(),
        "store.detail" => details(v),
        "store.review" => review(v),
        _ => unreachable!(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_tables_with_wide_names() {
        let text=clean("\r -\r \u{1b}[?25l名称           ID                     版本         匹配\r\n------------------------------------------------------------\r\nMDX Notes      maqibin.MDXNotes       1.0.3        Tag: 微信\r\n企业微信       Tencent.WeCom          5.0.16.6016  Tag: 微信\r\n");
        let rows = table(&text, false).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1]["version"], "5.0.16.6016");
        assert_eq!(rows[1]["id"], "Tencent.WeCom");
        let text="Name      Id                Version   Available\n----------------------------------------------\nExample   org.example.app   1.0       2.1\nAnother   org.other         2.9\n";
        let rows = table(text, true).unwrap();
        assert_eq!(rows[0]["available"], "2.1");
        assert_eq!(rows[1]["available"], "");
        assert!(table("Timeout", true).is_err());
    }
    #[test]
    fn parsed_show_is_exact() {
        let text="已找到 应用 [A.B]\n版本: 2.1\n发布者: A\n描述: 任何说明\n  换行\n许可证: abc\n安装：\n  安装程序类型： exe\n  安装程序 URL： https://example.org/app.exe";
        let app = show_info(text, "A.B").unwrap();
        assert_eq!(app["version"], "2.1");
        assert_eq!(app["type"], "exe");
        assert_eq!(app["url"], "https://example.org/app.exe");
        assert!(show_info(text, "A.C").is_err());
        assert_eq!(
            show_info(
                "Found Example [A.B]\nVersion: 1.0\nPublisher: Author",
                "A.B"
            )
            .unwrap()["publisher"],
            "Author"
        );
    }
    fn sample() -> Offer {
        Offer {
            serial: 57,
            at: Instant::now(),
            id: "A.B".into(),
            name: "mock".into(),
            scope: "user".into(),
            version: "2.1".into(),
            installed: None,
            meta: Value::Null,
        }
    }
    #[test]
    fn no_arbitrary_commands_or_silent_agreements() {
        for value in ["-q", "--all", "a;b", "x\\y", "../run", "foo&bar", "a.exe\n"] {
            assert!(!key(value) && !search_term(value) && !version(value))
        }
        assert!(search_term("微信"));
        assert!(search_term("Microsoft.VisualStudioCode"));
        let mut offer = sample();
        assert_eq!(
            offer.args(),
            vec![
                "install",
                "--id",
                "A.B",
                "--exact",
                "--version",
                "2.1",
                "--source",
                "winget",
                "--scope",
                "user",
                "--interactive",
                "--disable-interactivity",
                "--no-upgrade"
            ]
        );
        let input = json!({"ticket":57,"confirmed":true,"id":"A.B","version":"2.1","source":"winget","scope":"user","operation":"install"});
        assert!(offer.matches(&input));
        for key in [
            "confirmed",
            "ticket",
            "version",
            "source",
            "id",
            "scope",
            "operation",
        ] {
            let mut denied = input.clone();
            denied[key] = Value::Null;
            assert!(!offer.matches(&denied));
        }
        offer.installed = Some("2.0".to_string());
        assert!(!offer.matches(&input));
        assert_eq!(offer.args()[0], "upgrade");
        assert!(!offer.args().contains(&"--no-upgrade"));
        assert!(begin(&json!({"confirmed":true,"id":"A.B"})).is_err());
    }
    #[test]
    fn receipts_survive_restart_and_incomplete_writes() {
        let path = std::env::temp_dir().join(format!(
            "nearlymac-receipt-{}-{}.jsonl",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut offer = sample();
        offer.name = "演示应用".into();
        offer.meta = json!({"name":"测试","publisher":"模拟发布者","type":"msi","hash":"9".repeat(64),"url":"https://example.test/installer?token=private"});
        let mut initial = receipt(&offer, None, 10);
        initial["matched"] = json!(true);
        initial["url"] = json!("https://example.test");
        let mut bytes = serde_json::to_vec(&initial).unwrap();
        bytes.extend_from_slice(b"\n\xff\xfe\n{\"partial\":");
        std::fs::write(&path, bytes).unwrap();
        let recovered = read_ledger(&path);
        assert_eq!(recovered.len(), 1);
        assert!(recovered[0]["matched"].is_null() && recovered[0]["url"].is_null());
        offer.installed = Some("2.1".into());
        offer.version = "2.2".into();
        append_receipt(&path, &receipt(&offer, recovered.first(), 30)).unwrap();
        let rows = read_ledger(&path);
        std::fs::remove_file(&path).unwrap();
        assert_eq!(rows.len(), 2);
        let last = &rows[1];
        assert_eq!(last["managed"], true);
        assert_eq!(last["installedAt"], 10);
        assert_eq!(last["version"], "2.2");
        assert_eq!(last["hash"], "9".repeat(64));
        assert_eq!(last["publisher"], "模拟发布者");
        assert_eq!(last["name"], "演示应用");
    }
    #[test]
    fn history_cannot_invent_an_install() {
        let mut offer = sample();
        let initial = receipt(&offer, None, 10);
        offer.version = "2.2".into();
        offer.installed = Some("2.1".into());
        let next = receipt(&offer, Some(&initial), 20);
        assert_eq!(next["managed"], true);
        assert_eq!(next["installedAt"], 10);
        assert_eq!(receipt(&offer, None, 20)["managed"], false);
        assert_eq!(
            scoped_record(&json!({"id":"A.B","version":"2.6"}), &next, Some(&next))["matched"],
            false
        );
        assert!(scoped_record(&json!({"id":"A.C","version":"2.2"}), &next, None).is_null());
        assert_eq!(scoped_record(&next, &next, None)["matched"], false);
        assert_eq!(scoped_record(&next, &next, Some(&next))["matched"], true);
    }
    #[test]
    fn ambiguous_live_rows_are_not_claimed_as_installs() {
        let receipt = receipt(&sample(), None, 100);
        let records = std::collections::BTreeMap::from([("A.B".to_string(), receipt.clone())]);
        let live = json!({"id":"A.B","version":receipt["version"]});
        let mut rows = vec![live.clone(), live.clone()];
        annotate_scope(&mut rows, &records, "user", std::slice::from_ref(&live));
        assert!(rows
            .iter()
            .all(|r| r["history"]["matched"] == false && r["history"]["ambiguous"] == true));
        rows.pop();
        annotate_scope(&mut rows, &records, "user", &[live.clone(), live.clone()]);
        assert_eq!(rows[0]["history"]["matched"], false);
        annotate_scope(&mut rows, &records, "user", &[live]);
        assert_eq!(rows[0]["history"]["matched"], true);
    }
    #[test]
    fn receipts_keep_relevant_metadata_without_installer_urls() {
        let mut offer = sample();
        offer.installed = Some("1.0".to_string());
        offer.meta = json!({"name":"Other","publisher":"Vendor","type":"exe","hash":"9".repeat(64),"url":"https://example.test/installer?token=private"});
        let row = receipt(&offer, None, 10);
        assert_eq!(row["name"], "mock");
        assert_eq!(row["publisher"], "Vendor");
        assert_eq!(row["installer"], "exe");
        assert_eq!(row["hash"], "9".repeat(64));
        assert_eq!(row["previous"], "1.0");
        assert!(!row.to_string().contains("private"));
    }
    #[test]
    fn fixed_source_and_progress() {
        let trusted = format!(
            "名称 winget\n类型 Microsoft.PreIndexed.Package\n参数 {SOURCE}\n标识符 {FAMILY}"
        );
        assert!(official(&trusted));
        assert!(!official(&trusted.replace("microsoft.com", "other.org")));
        assert_eq!(progress_line(" ____█  38%").unwrap().1, Some(38));
        assert_eq!(progress_line(" _____ 512 KB / 1 MB").unwrap().1, Some(50));
        assert!(progress_line(" _____ 0 KB / 0 MB").is_none());
        assert!(progress_line("fake 999%").is_none());
    }
    #[test]
    #[ignore = "Explicit read-only WinGet smoke test, no installers or settings changes"]
    fn public_queries() {
        let status = handle("store.status", &Value::Null).unwrap();
        assert_eq!(status["source"], "winget");
        let rows = handle("store.search", &json!({"query":"微信"})).unwrap();
        assert!(rows
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["id"] == "Tencent.WeChat"));
        let info = show("Microsoft.VisualStudioCode", None, Some("user")).unwrap();
        assert!(info["hash"].as_str().is_some_and(|s| s.len() == 64));
        let list = packages(vec!["list"], true).unwrap();
        assert!(!list.is_empty());
    }
}
