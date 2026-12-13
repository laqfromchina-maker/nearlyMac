//! Read only the two Explorer notification toolbars. Match accessible names
//! against trusted labels locally; never return button labels or tooltip text.
use crate::system;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    ptr::{null, null_mut},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, LazyLock, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use windows::{
    core::Interface,
    Win32::{
        Foundation::HWND,
        System::Variant::VARIANT,
        UI::Accessibility::{AccessibleObjectFromWindow, IAccessible},
    },
};
use windows_sys::{
    w,
    Win32::{
        Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
        System::Diagnostics::ToolHelp::*,
        UI::WindowsAndMessaging::*,
    },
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
                matches.insert(i);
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
    button: Option<(usize, i32)>,
}

fn button_entry(text: &[u16], catalog: &Catalog, toolbar: usize, index: i32) -> Option<Entry> {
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
        let (id, label, _) = catalog
            .iter()
            .find(|(_, name, _)| name.eq_ignore_ascii_case(prefix))?;
        (label.clone(), Some(id.clone()), id.clone())
    };
    Some(Entry {
        id: format!("tray-{toolbar}-{index}-{tag}"),
        name,
        app_id,
        resident,
        button: Some((toolbar, index)),
    })
}

fn toolbar(overflow: bool) -> Option<IAccessible> {
    unsafe {
        let root = FindWindowW(w!("Shell_TrayWnd"), null());
        if root.is_null() {
            return None;
        }
        let parent = if overflow {
            FindWindowW(w!("NotifyIconOverflowWindow"), null())
        } else {
            let notify = FindWindowExW(root, null_mut(), w!("TrayNotifyWnd"), null());
            if notify.is_null() {
                return None;
            }
            FindWindowExW(notify, null_mut(), w!("SysPager"), null())
        };
        if parent.is_null() {
            return None;
        }
        let bar = FindWindowExW(parent, null_mut(), w!("ToolbarWindow32"), null());
        if bar.is_null() {
            return None;
        }
        let mut shell_pid = 0;
        let mut bar_pid = 0;
        GetWindowThreadProcessId(root, &mut shell_pid);
        GetWindowThreadProcessId(bar, &mut bar_pid);
        if shell_pid == 0 || shell_pid != bar_pid {
            return None;
        }
        let mut ptr = null_mut();
        AccessibleObjectFromWindow(HWND(bar), OBJID_CLIENT as u32, &IAccessible::IID, &mut ptr)
            .ok()?;
        (!ptr.is_null()).then(|| IAccessible::from_raw(ptr))
    }
}

const STALE: &str = "托盘项目已变化，请刷新后重试";
const BUSY: &str = "Windows 通知区域暂时无响应";
const TIMEOUT: Duration = Duration::from_millis(850);

fn scan(catalog: &Catalog, activate: Option<&Entry>, start: Instant) -> Result<Vec<Entry>, String> {
    let _com = system::Apartment::new();
    let mut items = Vec::new();
    for overflow in [false, true] {
        let Some(bar) = toolbar(overflow) else {
            continue;
        };
        // Use the toolbar slot rather than persisting COM pointers across apartments.
        let slot = usize::from(overflow);
        let count = unsafe { bar.accChildCount() }.unwrap_or_default().min(128);
        for i in 1..=count {
            if start.elapsed() >= TIMEOUT {
                return Err(BUSY.into());
            }
            if activate.is_some_and(|e| e.button != Some((slot, i))) {
                continue;
            }
            let child = VARIANT::from(i);
            let Ok(label) = (unsafe { bar.get_accName(&child) }) else {
                continue;
            };
            let Some(entry) = button_entry(&label, catalog, slot, i) else {
                continue;
            };
            if let Some(expected) = activate {
                if *expected != entry || start.elapsed() >= TIMEOUT {
                    return Err(STALE.into());
                }
                unsafe { bar.accDoDefaultAction(&child) }
                    .map_err(|_| "此应用不支持托盘默认操作")?;
                return Ok(Vec::new());
            }
            items.push(entry);
        }
    }
    if activate.is_some() {
        Err(STALE.into())
    } else {
        Ok(items)
    }
}

// Explorer's accessibility provider can block. Bound caller latency and
// permit at most one outstanding worker, even if the provider hangs forever.
fn native(
    catalog: Vec<(String, String, String)>,
    activate: Option<Entry>,
) -> Result<Vec<Entry>, String> {
    static BUSY_FLAG: AtomicBool = AtomicBool::new(false);
    if BUSY_FLAG.swap(true, Ordering::AcqRel) {
        return Err(BUSY.into());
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
            let result = scan(&catalog, activate.as_ref(), start);
            drop(guard);
            let _ = tx.send(result);
        })
        .map_err(|_| BUSY)?;
    rx.recv_timeout(TIMEOUT).map_err(|_| BUSY)?
}

static LAST: LazyLock<Mutex<HashMap<String, Entry>>> = LazyLock::new(Mutex::default);

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    let catalog = system::tray_apps();
    match action {
        "tray" => {
            let mut entries = native(catalog.clone(), None).unwrap_or_default();
            let active = running();
            for (i, app) in RESIDENTS.iter().enumerate() {
                if !active.contains(&i) || entries.iter().any(|e| e.resident == Some(i)) {
                    continue;
                }
                let Some(id) = app_id(app, &catalog) else {
                    continue;
                };
                if entries.iter().any(|e| e.app_id.as_ref() == Some(&id)) {
                    continue;
                }
                entries.push(Entry {
                    id: format!("resident-{id}"),
                    name: app.names[0].into(),
                    app_id: Some(id),
                    resident: Some(i),
                    button: None,
                });
            }
            let result=entries.iter().map(|e| json!({"id":e.id,"name":e.name,"appId":e.app_id,"icon":"","native":e.button.is_some()})).collect();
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
            if entry.button.is_some() {
                native(catalog, Some(entry))?;
                return Ok(Value::Null);
            }
            let i = entry.resident.ok_or(STALE)?;
            if !running().contains(&i) || app_id(&RESIDENTS[i], &catalog) != entry.app_id {
                return Err(STALE.into());
            }
            system::handle("launch", &json!({"id":entry.app_id.ok_or(STALE)?}))
        }
        _ => Err("未知托盘操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_labels_leave_the_worker() {
        let parse = |s: &str| {
            button_entry(&s.encode_utf16().collect::<Vec<_>>(), &[], 0, 1).map(|e| e.name)
        };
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
}
