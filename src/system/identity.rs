//! Associate top-level windows with AppsFolder entries. Never derive an
//! application identity from window titles, which often contain webpage names.
use super::{WindowKey, APPS};
use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    path::Path,
};
use windows::{
    core::Interface,
    Win32::{
        Storage::EnhancedStorage::PKEY_Link_TargetParsingPath,
        UI::Shell::{IShellItem, IShellItem2},
    },
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HWND, LPARAM},
    Storage::Packaging::Appx::GetApplicationUserModelId,
    System::{Com::CoTaskMemFree, Threading::*},
    UI::WindowsAndMessaging::*,
};

pub(super) struct App {
    pub pidl: Vec<u8>,
    pub name: String,
    model: String,
    pub target: String,
    pub kind: &'static str,
}

fn classify(name: &str, target: &str) -> &'static str {
    let name = name.to_lowercase();
    let file = Path::new(target);
    let ext = file
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or_default();
    if target.starts_with("https:")
        || target.starts_with("http:")
        || matches!(
            ext,
            "pdf"
                | "doc"
                | "docx"
                | "txt"
                | "rtf"
                | "md"
                | "html"
                | "htm"
                | "chm"
                | "hlp"
                | "url"
                | "scn"
                | "mscn"
                | "lnk"
                | "xlsx"
                | "pptx"
        )
        || [
            "手册",
            "说明书",
            "使用说明",
            "自述文件",
            "readme",
            "documentation",
            "user guide",
            "manual",
        ]
        .iter()
        .any(|label| name.contains(label))
    {
        return "doc";
    }
    if matches!(ext, "msc" | "bat" | "cmd" | "ps1" | "vbs" | "cpl" | "msi")
        || [
            "卸载",
            "修复安装",
            "uninstall",
            "快捷方式",
            "shortcut",
            "安装向导",
        ]
        .iter()
        .any(|label| name.contains(label))
        || file
            .file_name()
            .and_then(|x| x.to_str())
            .is_some_and(|x| x.starts_with("unins") || x == "setup.exe")
        || matches!(
            file.file_name().and_then(|x| x.to_str()),
            Some("wslg.exe" | "rundll32.exe" | "mmc.exe" | "msiexec.exe")
        )
    {
        return "tool";
    }
    "app"
}

impl App {
    pub fn from_item(item: &IShellItem, name: String, model: String, pidl: Vec<u8>) -> Self {
        let target = item
            .cast::<IShellItem2>()
            .ok()
            .and_then(|item| unsafe {
                let p = item.GetString(&PKEY_Link_TargetParsingPath).ok()?;
                let v = p.to_string().ok();
                CoTaskMemFree(p.0.cast());
                v
            })
            .unwrap_or_default()
            .to_lowercase();
        let kind = classify(&name, &target);
        Self {
            pidl,
            name,
            model: model.to_lowercase(),
            target,
            kind,
        }
    }
}

#[derive(Default)]
struct Process {
    path: String,
    model: String,
}

fn process(pid: u32) -> Process {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return Process::default();
        }
        let mut path = [0u16; 2048];
        let mut len = path.len() as u32;
        if QueryFullProcessImageNameW(handle, 0, path.as_mut_ptr(), &mut len) == 0 {
            len = 0;
        }
        let mut model = [0u16; 256];
        let mut count = model.len() as u32;
        if GetApplicationUserModelId(handle, &mut count, model.as_mut_ptr()) != 0 {
            count = 0;
        }
        CloseHandle(handle);
        Process {
            path: String::from_utf16_lossy(&path[..len as usize]),
            model: String::from_utf16_lossy(&model[..count.saturating_sub(1) as usize])
                .to_lowercase(),
        }
    }
}

// On Windows 10 the visible frame of a packaged app can belong to
// ApplicationFrameHost. The actual CoreWindow identifies the package.
fn frame_child(key: WindowKey) -> Option<Process> {
    unsafe extern "system" fn inspect(hwnd: HWND, param: LPARAM) -> i32 {
        let mut class = [0; 64];
        let n = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
        if String::from_utf16_lossy(&class[..n as usize]) == "Windows.UI.Core.CoreWindow" {
            GetWindowThreadProcessId(hwnd, param as *mut u32);
            return 0;
        }
        1
    }
    let mut pid = 0u32;
    unsafe {
        EnumChildWindows(
            key.hwnd as HWND,
            Some(inspect),
            (&mut pid as *mut u32) as LPARAM,
        );
    }
    (pid != 0 && pid != key.pid).then(|| process(pid))
}

pub(super) struct Identity {
    pub app_id: Option<String>,
    pub group: String,
    pub name: String,
}

pub(super) fn identify(key: WindowKey) -> Identity {
    let mut owner = process(key.pid);
    if owner
        .path
        .to_lowercase()
        .ends_with(r"\applicationframehost.exe")
    {
        if let Some(p) = frame_child(key) {
            owner = p;
        }
    }
    let path = owner.path.to_lowercase();
    let file = Path::new(&path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    let catalog = APPS.lock().unwrap_or_else(|e| e.into_inner());
    // Strongest match first. Only use an executable basename when unambiguous.
    let mut best = 0;
    let mut found = None;
    for (id, app) in catalog.iter() {
        let score = if !owner.model.is_empty() && app.model == owner.model {
            5
        } else if file == "explorer.exe" && app.model == "microsoft.windows.explorer" {
            4
        } else if file == "chatgpt.exe"
            && app.name.eq_ignore_ascii_case("ChatGPT")
            && app.model.starts_with("openai.")
        {
            4
        } else if !path.is_empty() && app.target == path && app.kind == "app" {
            3
        } else if !file.is_empty()
            && app.kind == "app"
            && Path::new(&app.target)
                .file_name()
                .is_some_and(|v| v == file)
        {
            2
        } else {
            continue;
        };
        if score > best {
            best = score;
            found = Some((id, app));
        } else if score == best {
            found = None;
        }
    }
    if let Some((id, app)) = found {
        return Identity {
            app_id: Some(id.clone()),
            group: id.clone(),
            name: app.name.clone(),
        };
    }
    drop(catalog);
    let mut hash = DefaultHasher::new();
    if !owner.model.is_empty() {
        owner.model.hash(&mut hash);
    } else if !path.is_empty() {
        path.hash(&mut hash);
    } else {
        key.pid.hash(&mut hash);
    }
    let name = Path::new(&owner.path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_owned();
    Identity {
        app_id: None,
        group: format!("proc-{:016x}", hash.finish()),
        name,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn kind_respects_targets() {
        assert_eq!(classify("ChatGPT", ""), "app");
        assert_eq!(classify("Handbook", r"c:\manuals\guide.pdf"), "doc");
        assert_eq!(classify("Site", "https://example.org"), "doc");
        assert_eq!(classify("Uninstall demo", r"c:\demo\uninst.exe"), "tool");
        assert_eq!(classify("工具", r"c:\tools\tool.exe"), "app");
    }
}
