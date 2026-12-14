//! Bind Explorer notification icons to stable application identities. Only
//! canonical names leave this module, never account, message or tooltip text.
use crate::system;
mod buttons;
#[cfg(test)]
mod probe;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, LazyLock, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
    System::{Diagnostics::ToolHelp::*, RemoteDesktop::ProcessIdToSessionId},
    UI::WindowsAndMessaging::*,
};

struct Resident {
    names: &'static [&'static str],
    files: &'static [&'static str],
}

// These apps can have a tray presence even when no main window is visible.
// The process fallback is always marked separately from real tray buttons.
const RESIDENTS: &[Resident] = &[
    Resident {
        names: &["QQ音乐", "QQMusic"],
        files: &["qqmusic.exe"],
    },
    Resident {
        names: &["QQ", "腾讯QQ"],
        files: &["qq.exe"],
    },
    Resident {
        names: &["微信", "WeChat", "Weixin"],
        files: &["wechat.exe", "weixin.exe"],
    },
    Resident {
        names: &["网易云音乐", "NetEase Cloud Music", "CloudMusic"],
        files: &["cloudmusic.exe"],
    },
    Resident {
        names: &["钉钉", "DingTalk"],
        files: &["dingtalk.exe"],
    },
    Resident {
        names: &["飞书", "Feishu", "Lark"],
        files: &["feishu.exe", "lark.exe"],
    },
    Resident {
        names: &["企业微信", "WeCom"],
        files: &["wxwork.exe"],
    },
    Resident {
        names: &["腾讯会议", "Tencent Meeting"],
        files: &["wemeetapp.exe"],
    },
    Resident {
        names: &["Steam"],
        files: &["steam.exe"],
    },
    Resident {
        names: &["OneDrive", "Microsoft OneDrive"],
        files: &["onedrive.exe"],
    },
    Resident {
        names: &["百度网盘", "BaiduNetdisk"],
        files: &["baidunetdisk.exe"],
    },
    Resident {
        names: &["Microsoft Teams", "Teams"],
        files: &["ms-teams.exe", "teams.exe"],
    },
    Resident {
        names: &["Telegram", "Telegram Desktop"],
        files: &["telegram.exe"],
    },
    Resident {
        names: &["Discord"],
        files: &["discord.exe"],
    },
    Resident {
        names: &["Snipaste"],
        files: &["snipaste.exe"],
    },
    Resident {
        names: &["ChatGPT"],
        files: &["chatgpt.exe"],
    },
    Resident {
        names: &["ToDesk"],
        files: &["todesk.exe"],
    },
];

type Catalog = [(String, String, String)];

fn app_id(app: &Resident, catalog: &Catalog) -> Option<String> {
    let mut candidates = catalog.iter().filter(|(_, name, exe)| {
        app.files.contains(&exe.as_str())
            || (exe.is_empty()
                && app
                    .names
                    .iter()
                    .any(|label| name.eq_ignore_ascii_case(label)))
    });
    let first = candidates.next()?;
    // Never choose between unrelated shortcuts to the same executable.
    if candidates.next().is_some() {
        let mut exact = catalog.iter().filter(|(_, name, exe)| {
            app.names
                .iter()
                .any(|label| name.eq_ignore_ascii_case(label))
                && (exe.is_empty() || app.files.contains(&exe.as_str()))
        });
        let result = exact.next()?;
        return exact.next().is_none().then(|| result.0.clone());
    }
    Some(first.0.clone())
}

fn running() -> HashSet<usize> {
    let mut matches = HashSet::new();
    unsafe {
        let mut session = 0;
        if ProcessIdToSessionId(std::process::id(), &mut session) == 0 {
            return matches;
        }
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return matches;
        }
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut ok = Process32FirstW(snap, &mut entry);
        while ok != 0 {
            let n = entry
                .szExeFile
                .iter()
                .position(|v| *v == 0)
                .unwrap_or(entry.szExeFile.len());
            let exe = String::from_utf16_lossy(&entry.szExeFile[..n]).to_ascii_lowercase();
            if let Some(i) = RESIDENTS
                .iter()
                .position(|r| r.files.contains(&exe.as_str()))
            {
                let mut other = 0;
                if ProcessIdToSessionId(entry.th32ProcessID, &mut other) != 0 && other == session {
                    matches.insert(i);
                }
            }
            ok = Process32NextW(snap, &mut entry);
        }
        CloseHandle(snap);
    }
    matches
}

#[derive(Clone, PartialEq)]
struct Entry {
    id: String,
    name: String,
    app_id: Option<String>,
    resident: Option<usize>,
    native: bool,
}

fn button_entry(text: &[u16], catalog: &Catalog) -> Option<Entry> {
    // Deliberately ignore any account, song, status or message after the
    // application prefix. Only allow canonical app labels in our result.
    let end = text
        .iter()
        .take(65)
        .position(|c| matches!(c, 0 | 10 | 13 | 58 | 65306))
        .unwrap_or(text.len().min(65));
    if end == 0 || end > 64 {
        return None;
    }
    let prefix = String::from_utf16_lossy(&text[..end]);
    let prefix = prefix.trim();
    let resident = RESIDENTS.iter().position(|r| {
        r.names.iter().any(|name| {
            prefix
                .get(..name.len())
                .is_some_and(|s| s.eq_ignore_ascii_case(name))
                && prefix[name.len()..]
                    .chars()
                    .next()
                    .is_none_or(|c| c.is_whitespace() || "-（([".contains(c))
        })
    });
    let (name, app_id, tag) = if let Some(i) = resident {
        let app = &RESIDENTS[i];
        (
            app.names[0].to_owned(),
            app_id(app, catalog),
            format!("known-{i}"),
        )
    } else {
        let mut matches = catalog
            .iter()
            .filter(|(_, name, _)| name.eq_ignore_ascii_case(prefix));
        let (id, label, _) = matches.next()?;
        if matches.next().is_some() {
            return None;
        }
        (label.clone(), Some(id.clone()), id.clone())
    };
    Some(Entry {
        id: format!("tray-{tag}"),
        name,
        app_id,
        resident,
        native: true,
    })
}

const STALE: &str = "托盘项目已变化，请刷新后重试";
const BUSY: &str = "Windows 通知区域暂时无响应";
const TIMEOUT: Duration = Duration::from_millis(1600);

fn same_app(expected: &Entry, current: &Entry) -> bool {
    expected.id == current.id
        && expected.resident == current.resident
        && expected.app_id == current.app_id
}

// Explorer's accessibility provider can block. Bound caller latency and
// permit at most one outstanding worker, even if the provider hangs forever.
fn native(
    catalog: Vec<(String, String, String)>,
    activate: Option<(Entry, bool)>,
) -> Result<Vec<Entry>, String> {
    static BUSY_FLAG: AtomicBool = AtomicBool::new(false);
    // A foreground change can start an automatic refresh just before a
    // user's click. Let that lookup finish; never block the desktop thread.
    let queued = Instant::now();
    while BUSY_FLAG.swap(true, Ordering::AcqRel) {
        if activate.is_none() || queued.elapsed() >= Duration::from_millis(450) {
            return Err(BUSY.into());
        }
        thread::sleep(Duration::from_millis(15));
    }
    struct Release;
    impl Drop for Release {
        fn drop(&mut self) {
            BUSY_FLAG.store(false, Ordering::Release);
        }
    }
    let guard = Release;
    let (tx, rx) = mpsc::sync_channel(1);
    let start = Instant::now();
    thread::Builder::new()
        .name("tray-accessibility".into())
        .spawn(move || {
            let result = buttons::scan(
                &catalog,
                activate.as_ref().map(|(entry, window)| (entry, *window)),
                start,
            );
            drop(guard);
            let _ = tx.send(result);
        })
        .map_err(|_| BUSY)?;
    rx.recv_timeout(TIMEOUT).map_err(|_| BUSY)?
}

static LAST: LazyLock<Mutex<HashMap<String, Entry>>> = LazyLock::new(Mutex::default);

fn residents(mut entries: Vec<Entry>, catalog: &Catalog, active: &HashSet<usize>) -> Vec<Entry> {
    for (i, app) in RESIDENTS.iter().enumerate() {
        if !active.contains(&i) || entries.iter().any(|e| e.resident == Some(i)) {
            continue;
        }
        let Some(id) = app_id(app, catalog) else {
            continue;
        };
        if entries.iter().any(|e| e.app_id.as_ref() == Some(&id)) {
            continue;
        }
        entries.push(Entry {
            id: format!("tray-known-{i}"),
            name: app.names[0].into(),
            app_id: Some(id),
            resident: Some(i),
            native: false,
        });
    }
    entries
}

fn activate(entry: Entry, preferred: Option<&str>) -> Result<Value, String> {
    if let Some(id) = &entry.app_id {
        if let Some(key) = system::tray_window(id, preferred) {
            return system::handle("focus", &json!({"id":key.id()}));
        }
    }
    let foreground = unsafe { GetForegroundWindow() };
    let wants_window = entry.resident.is_some_and(|i| needs_window(&RESIDENTS[i]));
    let invoked = if entry.native {
        match native(system::tray_apps(), Some((entry.clone(), wants_window))) {
            Ok(_) => true,
            Err(err) if err == BUSY || entry.resident.is_none() => return Err(err),
            Err(_) => false,
        }
    } else {
        false
    };
    let Some(i) = entry.resident else {
        return if invoked {
            Ok(Value::Null)
        } else {
            Err(STALE.into())
        };
    };
    let Some(id) = &entry.app_id else {
        return if invoked {
            Ok(Value::Null)
        } else {
            Err(STALE.into())
        };
    };
    if invoked {
        // MSAA may report success for a single click even when a messenger
        // requires a double click. Don't relaunch arbitrary tray utilities.
        if !wants_window {
            return Ok(Value::Null);
        }
        for delay in [100, 180, 300] {
            thread::sleep(Duration::from_millis(delay));
            if let Some(key) = system::tray_window(id, preferred) {
                return system::handle("focus", &json!({"id":key.id()}));
            }
            if unsafe { GetForegroundWindow() } != foreground {
                return Ok(Value::Null);
            }
        }
    }
    // The only allowed fallback is the same unambiguous AppsFolder item,
    // still matched to a known running program. Never execute tooltip text.
    let fresh = system::tray_apps();
    if !running().contains(&i) || app_id(&RESIDENTS[i], &fresh).as_ref() != Some(id) {
        return Err(STALE.into());
    }
    if let Some(key) = system::tray_window(id, preferred) {
        return system::handle("focus", &json!({"id":key.id()}));
    }
    system::handle("launch", &json!({"id":id}))
}

fn needs_window(app: &Resident) -> bool {
    matches!(
        app.files[0],
        "qq.exe"
            | "qqmusic.exe"
            | "wechat.exe"
            | "cloudmusic.exe"
            | "wxwork.exe"
            | "dingtalk.exe"
            | "feishu.exe"
            | "telegram.exe"
            | "discord.exe"
            | "chatgpt.exe"
            | "todesk.exe"
    )
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    match action {
        "tray" => {
            let catalog = system::tray_apps();
            let buttons = match native(catalog.clone(), None) {
                Ok(list) => list,
                Err(e) => {
                    // A transient busy result must not erase the last verified
                    // icons while a click is already being dispatched.
                    if !LAST.lock().unwrap_or_else(|e| e.into_inner()).is_empty() {
                        return Err(e);
                    }
                    Vec::new()
                }
            };
            let entries = residents(buttons, &catalog, &running());
            let result=entries.iter().map(|e|json!({"id":e.id,"name":e.name,"appId":e.app_id,"icon":"","native":e.native})).collect();
            *LAST.lock().unwrap_or_else(|e| e.into_inner()) =
                entries.into_iter().map(|e| (e.id.clone(), e)).collect();
            Ok(Value::Array(result))
        }
        "tray.activate" => {
            let id = data["id"].as_str().ok_or(STALE)?;
            let entry = LAST
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .get(id)
                .cloned()
                .ok_or(STALE)?;
            if data["nativeOnly"] == true {
                if !entry.native {
                    return Err(STALE.into());
                }
                native(system::tray_apps(), Some((entry, false)))?;
                return Ok(Value::Null);
            }
            activate(entry, data["preferred"].as_str())
        }
        _ => Err("未知托盘操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_labels_leave_the_worker() {
        let parse =
            |s: &str| button_entry(&s.encode_utf16().collect::<Vec<_>>(), &[]).map(|e| e.name);
        assert_eq!(parse("QQ音乐 - 示例曲目"), Some("QQ音乐".to_owned()));
        assert_eq!(parse("微信：测试文字"), Some("微信".to_owned()));
        assert_eq!(parse("网易云音乐\n示例"), Some("网易云音乐".to_owned()));
        assert_eq!(parse("QQ浏览器"), None);
        assert_eq!(parse("未知通知"), None);
    }
    #[test]
    fn arbitrary_activation_rejected() {
        assert!(handle("tray.activate", &json!({"id":"not-an-entry"})).is_err());
    }
    #[test]
    fn identity_survives_refresh_and_a_change_of_provider() {
        let catalog = vec![("app-1".into(), "微信".into(), "weixin.exe".into())];
        let parse =
            |s: &str| button_entry(&s.encode_utf16().collect::<Vec<_>>(), &catalog).unwrap();
        let native = parse("微信：状态");
        let weixin = parse("WeChat - status");
        assert!(same_app(&native, &weixin));
        assert!(!same_app(&native, &parse("QQ")));
        let matches = HashSet::from([native.resident.unwrap()]);
        let process = residents(Vec::new(), &catalog, &matches);
        assert_eq!(process.len(), 1);
        assert!(same_app(&process[0], &native) && !process[0].native);
        assert_eq!(residents(vec![native], &catalog, &matches).len(), 1);
    }

    #[test]
    fn ambiguous_shortcuts_are_not_activated() {
        let catalog = vec![
            ("app-a".into(), "QQ".into(), "qq.exe".into()),
            ("app-b".into(), "QQ".into(), "qq.exe".into()),
        ];
        let qq = button_entry(&"QQ".encode_utf16().collect::<Vec<_>>(), &catalog).unwrap();
        assert!(qq.app_id.is_none());
        assert!(residents(Vec::new(), &catalog, &HashSet::from([qq.resident.unwrap()])).is_empty());
        assert!(needs_window(&RESIDENTS[qq.resident.unwrap()]));
        let sync = RESIDENTS
            .iter()
            .find(|e| e.files.contains(&"onedrive.exe"))
            .unwrap();
        assert!(!needs_window(sync));
    }
}
