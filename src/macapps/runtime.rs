//! Optional offline trials. Only a pinned portable Scion release can be used.
//! There is no installer, network downloader, association or Start menu entry.
use super::*;
use std::sync::atomic::{AtomicBool, Ordering};
mod isolated;
mod package;

const BUNDLE: &str = crate::bundled::SCION_FILE;
const DIRECTORY: &str = "scion-0.2.0-windows-x64";
const SHA256: &str = crate::bundled::SCION_SHA;
const PANEL: &[u8] = include_bytes!("../../tools/compat/HelloPanel.macho");
struct Job {
    id: String,
    phase: String,
    stop: bool,
}
type Slot = Mutex<Option<Job>>;
static ACTIVE: Slot = Mutex::new(None);
static SHUTTING_DOWN: AtomicBool = AtomicBool::new(false);
fn is_stopped(slot: &Slot) -> bool {
    SHUTTING_DOWN.load(Ordering::Acquire)
        || slot
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .is_some_and(|job| job.stop)
}
fn cancelled() -> bool {
    is_stopped(&ACTIVE)
}
pub fn shutdown() {
    SHUTTING_DOWN.store(true, Ordering::Release);
    // Let the worker close the job and release the temporary profile. The job
    // is also kill-on-close if Windows itself ends this session abruptly.
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(5) {
        if ACTIVE.lock().unwrap_or_else(|e| e.into_inner()).is_none() {
            break;
        }
        thread::sleep(Duration::from_millis(40));
    }
}
fn phase(label: &str) {
    if let Some(job) = ACTIVE.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        job.phase = label.into();
    }
}

pub(super) struct Ticket<'a> {
    slot: &'a Slot,
    id: String,
    arch: String,
}
impl Drop for Ticket<'_> {
    fn drop(&mut self) {
        *self.slot.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}
impl Ticket<'_> {
    pub(super) fn execute(self) -> Reply {
        self.execute_with(bundle)
    }
    fn execute_with(self, resolve: impl FnOnce() -> Result<PathBuf, String>) -> Reply {
        let task = || {
            if is_stopped(self.slot) {
                return Err("已取消".into());
            }
            let zip = resolve()?;
            if self.id == "panel" {
                run_panel(&zip)
            } else {
                test_application(&self.id, &zip, Duration::from_secs(180), &self.arch)
            }
        };
        let result = task();
        if is_stopped(self.slot) {
            return Ok(json!({"result":"stopped","diagnostic":"已取消本次运行"}));
        }
        result
    }
}
pub(super) fn reserve(action: &str, data: &Value) -> Result<Ticket<'static>, String> {
    reserve_in(&ACTIVE, action, data)
}
fn reserve_in<'a>(slot: &'a Slot, action: &str, data: &Value) -> Result<Ticket<'a>, String> {
    if data["confirm"] != true {
        return Err("请先确认运行".into());
    }
    let (id, arch, label) = match action {
        "mac.selfcheck" => ("panel", "x86_64", "正在校验 Scion…"),
        "mac.trial" => {
            let id = data["id"]
                .as_str()
                .filter(|v| valid(v))
                .ok_or("无效的镜像编号")?;
            let arch = data["arch"].as_str().unwrap_or("auto");
            if !matches!(arch, "auto" | "x86_64" | "arm64") {
                return Err("无效的处理器架构".into());
            }
            (id, arch, "正在校验镜像与运行时…")
        }
        _ => return Err("未知试运行请求".into()),
    };
    let mut active = slot.lock().map_err(|_| "无法读取试运行状态")?;
    if SHUTTING_DOWN.load(Ordering::Acquire) || active.is_some() {
        return Err("上一项试运行尚未结束，请稍后重试".into());
    }
    *active = Some(Job {
        id: id.to_owned(),
        phase: label.to_owned(),
        stop: false,
    });
    Ok(Ticket {
        slot,
        id: id.to_owned(),
        arch: arch.to_owned(),
    })
}
pub(super) fn stop(data: &Value) -> Reply {
    stop_in(&ACTIVE, data)
}
fn stop_in(slot: &Slot, data: &Value) -> Reply {
    let mut active = slot.lock().map_err(|_| "无法读取试运行状态")?;
    if let Some(job) = active.as_mut().filter(|job| data["id"] == job.id) {
        job.stop = true;
        return Ok(json!(true));
    }
    Ok(json!(false))
}
struct Trial {
    root: PathBuf,
    name: String,
}
impl Trial {
    fn new(base: &Path) -> Result<Self, String> {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos();
        let name = format!("nearlyMac.t{:x}{nonce:x}", std::process::id());
        let root = base.join(&name);
        fs::create_dir(&root).map_err(|e| format!("无法新建试运行目录 · {e}"))?;
        Ok(Self { root, name })
    }
}
impl Drop for Trial {
    fn drop(&mut self) {
        if !self.name.starts_with("nearlyMac.t")
            || self.root.file_name().and_then(|n| n.to_str()) != Some(self.name.as_str())
        {
            return;
        }
        // remove_dir_all on Windows never follows reparse points. The grant
        // inside the AppContainer is read only and ends before this cleanup.
        for _ in 0..5 {
            if fs::remove_dir_all(&self.root).is_ok() || !self.root.exists() {
                return;
            }
            thread::sleep(Duration::from_millis(80));
        }
    }
}

fn bundle() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(exe.parent().ok_or("无法定位程序目录")?.join(BUNDLE))
}
fn locked_copy(path: &Path, id: &str) -> Result<File, String> {
    if !regular(path) {
        return Err("未找到所需的本地文件，或者文件不符合要求".into());
    }
    let mut f = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .open(path)
        .map_err(|e| e.to_string())?;
    if digest_while(&mut f, || !cancelled())? != id {
        return Err("文件的 SHA-256 校验不通过，已取消启动".into());
    }
    Ok(f)
}
/// The ONLY archive allowed to write files through 7-Zip is the fixed,
/// checksum-verified Scion distribution. DMG data comes through a byte pipe.
fn unpack_engine(trial: &Trial, zip: &Path) -> Result<PathBuf, String> {
    let _locked = locked_copy(zip, SHA256)?;
    let mut child = Command::new(archiver()?)
        .args(["x", "-bd", "-y", "-aos", "-sns-"])
        .arg(format!("-o{}", trial.root.display()))
        .arg("--")
        .arg(zip)
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("无法启动 7-Zip · {e}"))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(s)) if s.success() => break,
            Ok(None) if started.elapsed() < Duration::from_secs(60) && !cancelled() => {
                thread::sleep(Duration::from_millis(60))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(if cancelled() {
                    "试运行已取消"
                } else {
                    "未能展开 Scion 运行时"
                }
                .into());
            }
        }
    }
    let exe = trial.root.join(DIRECTORY).join("scion.exe");
    if !regular(&exe) {
        return Err("无法验证 Scion 运行时".into());
    }
    Ok(exe)
}
pub(super) fn status() -> Reply {
    let zip = bundle()?;
    let active = ACTIVE.lock().map_err(|_| "无法读取试运行状态")?;
    Ok(
        json!({"available":regular(&zip)&&archiver().is_ok(),"archive":BUNDLE,"version":"0.2.0","active":active.as_ref().map(|job|json!({"id":job.id,"phase":job.phase}))}),
    )
}
fn run_panel(zip: &Path) -> Reply {
    let _guard = CHANGES.try_lock().map_err(|_| "资料库正在执行另一项操作")?;
    let trial = Trial::new(&library()?)?;
    let engine = unpack_engine(&trial, zip)?;
    if cancelled() {
        return Err("已取消自检".into());
    }
    // This Mach-O is compiled from our Rust source and embedded with the host.
    // Never use a user-supplied path, hash or guest program for the self-check.
    let binary = trial.root.join("HelloPanel");
    fs::write(&binary, PANEL).map_err(|e| format!("无法准备内置示例 · {e}"))?;
    phase("正在验证 AppKit 窗口和控件…");
    let mut report = isolated::run(&trial, &engine, &binary, Duration::from_secs(12), "x86_64")?;
    let trace = report["diagnostic"].as_str().unwrap_or_default();
    let completed = ["macho", "objc", "window", "control"]
        .into_iter()
        .take_while(|key| {
            trace
                .lines()
                .any(|line| line.trim() == format!("nearlyMac.check.{key}"))
        })
        .count();
    report["completed"] = json!(completed);
    report["verified"] =
        json!(completed == 4 && report["exitCode"] == "0x00000000" && report["isolated"] == true);
    Ok(report)
}
fn test_application(id: &str, zip: &Path, duration: Duration, arch: &str) -> Reply {
    let _guard = CHANGES.try_lock().map_err(|_| "资料库正在执行另一项操作")?;
    let lib = library()?;
    let meta = record(&lib, id).ok_or("未找到对应的资料库副本")?;
    if !matches!(arch, "auto" | "arm64" | "x86_64")
        || arch != "auto"
            && !meta["architectures"]
                .as_array()
                .is_some_and(|list| list.iter().any(|a| a == arch))
    {
        return Err("应用包不支持所选的处理器架构".into());
    }
    let image = lib.join(format!("{id}.dmg"));
    let _image = locked_copy(&image, id)?;
    if cancelled() {
        return Err("试运行已取消".into());
    }
    let trial = Trial::new(&lib)?;
    let engine = unpack_engine(&trial, zip)?;
    phase("正在验证应用包结构…");
    let app = package::unpack(&image, &trial.root, &meta)?;
    if cancelled() {
        return Err("试运行已取消".into());
    }
    phase("正在创建无网络权限的 Windows 容器…");
    isolated::run(&trial, &engine, &app, duration, arch)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> PathBuf {
        assert_eq!(
            std::env::var("NEARLYMAC_SCION_TEST").as_deref(),
            Ok("1"),
            "requires explicit local test"
        );
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("compat-check")
            .join(BUNDLE)
    }
    #[test]
    fn closing_before_worker_start_cancels_only_that_session() {
        let slot = Mutex::new(None);
        let id = "c".repeat(64);
        let input = json!({"confirm":true,"id":id,"arch":"x86_64"});
        let first = reserve_in(&slot, "mac.trial", &input).unwrap();
        assert_eq!(stop_in(&slot, &json!({"id":"panel"})).unwrap(), false);
        assert!(!is_stopped(&slot));
        assert_eq!(stop_in(&slot, &input).unwrap(), true);
        assert!(reserve_in(&slot, "mac.trial", &input).is_err());
        assert_eq!(
            first
                .execute_with(|| panic!("cancelled before any disk operation"))
                .unwrap()["result"],
            "stopped"
        );
        let next = reserve_in(&slot, "mac.selfcheck", &json!({"confirm":true})).unwrap();
        assert!(!is_stopped(&slot));
        assert_eq!(stop_in(&slot, &input).unwrap(), false);
        assert_eq!(stop_in(&slot, &json!({"id":"panel"})).unwrap(), true);
        assert_eq!(next.execute().unwrap()["result"], "stopped");
        assert!(slot.lock().unwrap().is_none());
    }
    #[test]
    fn confirmation_and_identity() {
        assert!(reserve("mac.trial", &json!({"id":"a".repeat(64)})).is_err());
        assert!(reserve("mac.trial", &json!({"confirm":true,"id":"../desktop"})).is_err());
        assert!(stop(&Value::Null).is_ok());
        assert!(reserve("mac.selfcheck", &json!({"id":"panel"})).is_err());
        assert!(super::super::macho(PANEL).is_some());
    }
    #[test]
    #[ignore = "uses the official Scion archive, checks the built-in AppKit Mach-O in an offline AppContainer"]
    fn check_appkit() {
        let report = reserve("mac.selfcheck", &json!({"confirm":true}))
            .unwrap()
            .execute_with(|| Ok(fixture()))
            .unwrap();
        println!("{report}");
        assert_eq!(report["verified"], true);
    }
    #[test]
    #[ignore = "uses the official Scion archive, in a temporary offline AppContainer"]
    fn check_profile() {
        let zip = fixture();
        let trial = Trial::new(&library().unwrap()).unwrap();
        let engine = unpack_engine(&trial, &zip).unwrap();
        let demo = zip.with_file_name("HelloMac");
        let binary = trial.root.join("HelloMac");
        let sample = fs::read(demo).expect("run tools/compat/build-sample.ps1 first");
        assert!(super::super::macho(&sample).is_some());
        fs::write(&binary, sample).unwrap();
        let report =
            isolated::run(&trial, &engine, &binary, Duration::from_secs(10), "auto").unwrap();
        println!("{}", report);
        assert!(report["isolated"] == true);
        assert_eq!(report["exitCode"], "0x00000000");
        assert!(report["diagnostic"]
            .as_str()
            .unwrap_or_default()
            .contains("Hello from a Rust macOS Mach-O!"));
    }
    #[test]
    #[ignore = "requires an explicitly opted-in, imported local DMG"]
    fn requested_application() {
        let zip = fixture();
        let id =
            std::env::var("NEARLYMAC_TRIAL_IMAGE_SHA256").expect("select a specific imported DMG");
        assert!(valid(&id));
        let arch = std::env::var("NEARLYMAC_TRIAL_ARCH").unwrap_or("auto".into());
        let report = test_application(&id, &zip, Duration::from_secs(15), &arch).unwrap();
        println!("{}", report);
        assert!(report["isolated"] == true);
    }
}
