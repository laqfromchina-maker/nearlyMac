//! The browser never shares the shell's profile, IPC bridge or custom protocol.
use super::{EventProxy, Message, Reply};
use serde_json::{json, Value};
use std::{
    cell::RefCell,
    collections::{hash_map::DefaultHasher, HashMap},
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    rc::Rc,
};
use tao::window::Window;
use wry::{
    dpi::{LogicalPosition, LogicalSize},
    NewWindowResponse, PageLoadEvent, Rect, WebContext, WebView, WebViewBuilder,
};

pub fn web_address(input: &str) -> bool {
    url::Url::parse(input).is_ok_and(|url| {
        matches!(url.scheme(), "https" | "http")
            && url.has_host()
            && url.host_str() != Some("luma.localhost")
            && url.username().is_empty()
            && url.password().is_none()
    })
}

pub struct Browser {
    tabs: HashMap<u64, WebView>,
    context: WebContext,
    active: Option<u64>,
    proxy: EventProxy,
    downloads: Rc<RefCell<Downloads>>,
}

// WebView2 supplies a suggested absolute path, usually in the Windows
// Downloads folder. Discard its directory, never pass it through as-is.
fn download_name(suggested: &Path) -> Result<&str, String> {
    let name = suggested
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let device = matches!(
        stem.as_str(),
        "AUX" | "CON" | "NUL" | "PRN" | "CONIN$" | "CONOUT$"
    ) || stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s));
    if name.is_empty()
        || name.ends_with([' ', '.'])
        || device
        || name.encode_utf16().count() > 230
        || name.chars().any(|c| {
            c.is_control()
                || r#"\/:*?"<>|"#.contains(c)
                || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
    {
        return Err("下载文件名无效，请更换文件名后重试".into());
    }
    Ok(name)
}

// Reservations are shared across tabs. WebView2 may start two identically
// named downloads before either one is visible on disk.
#[derive(Default)]
struct Downloads(HashMap<String, u64>);

impl Downloads {
    fn token(tab: u64, url: &str) -> u64 {
        let mut hash = DefaultHasher::new();
        (tab, url).hash(&mut hash);
        hash.finish()
    }

    fn reserve(&mut self, root: &Path, suggested: &Path, token: u64) -> Result<PathBuf, String> {
        let name = download_name(suggested)?;
        let leaf = Path::new(name);
        let stem = leaf.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
        let ext = &name[stem.len()..];
        for i in 0..10000 {
            let candidate = if i == 0 {
                root.join(name)
            } else {
                root.join(format!("{stem} ({i}){ext}"))
            };
            if !candidate.is_absolute() || candidate.parent() != Some(root) {
                return Err("无法确定下载目录".into());
            }
            let key = candidate.to_string_lossy().to_lowercase();
            if self.0.contains_key(&key) {
                continue;
            }
            // A dangling symlink or existing directory also occupies this name.
            match std::fs::symlink_metadata(&candidate) {
                Ok(_) => continue,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    self.0.insert(key, token);
                    return Ok(candidate);
                }
                Err(e) => return Err(format!("下载目录不可用 · {e}")),
            }
        }
        Err("同名文件过多，请整理下载目录".into())
    }

    fn finish(&mut self, token: u64, path: Option<&Path>) {
        if let Some(path) = path {
            self.0.remove(&path.to_string_lossy().to_lowercase());
        } else {
            // A failed download has no result path. Never release a reservation
            // belonging to another concurrent request for the same URL.
            if self.0.values().filter(|v| **v == token).count() == 1 {
                self.0.retain(|_, v| *v != token);
            }
        }
    }
}

fn bounds(data: &Value) -> Rect {
    let n = |key: &str| {
        data[key]
            .as_f64()
            .unwrap_or_default()
            .clamp(0., 32768.)
            .round() as u32
    };
    Rect {
        position: LogicalPosition::new(n("x") as i32, n("y") as i32).into(),
        size: LogicalSize::new(n("w").max(1), n("h").max(1)).into(),
    }
}

impl Browser {
    pub fn new(context: WebContext, proxy: EventProxy) -> Self {
        Self {
            tabs: HashMap::new(),
            context,
            active: None,
            proxy,
            downloads: Rc::default(),
        }
    }

    fn create(&mut self, window: &Window, id: u64, url: &str, data: &Value) -> Result<(), String> {
        if self.tabs.len() >= 12 {
            return Err("最多可以同时浏览 12 个网页".into());
        }
        let (load, title, popup) = (self.proxy.clone(), self.proxy.clone(), self.proxy.clone());
        let (start, done) = (self.proxy.clone(), self.proxy.clone());
        let (reserve, finish) = (self.downloads.clone(), self.downloads.clone());
        let view = WebViewBuilder::new_with_web_context(&mut self.context)
            .with_devtools(false)
            .with_focused(false)
            .with_visible(false)
            .with_url(url)
            .with_bounds(bounds(data))
            .with_navigation_handler(|s| web_address(&s))
            .with_download_started_handler(move |url, path| {
                let result = crate::finder::library_dir("downloads").and_then(|root| {
                    reserve
                        .borrow_mut()
                        .reserve(&root, path, Downloads::token(id, &url))
                });
                let (allow, message) = match result {
                    Ok(destination) => {
                        *path = destination;
                        (true, "正在下载到访达的“下载”文件夹".to_owned())
                    }
                    Err(reason) => (false, format!("已取消下载 · {reason}")),
                };
                let _ = start.send_event(Message::Page(id, json!({"download":message})));
                allow
            })
            .with_download_completed_handler(move |url, path, success| {
                finish
                    .borrow_mut()
                    .finish(Downloads::token(id, &url), path.as_deref());
                let message = if success {
                    let name = path
                        .as_deref()
                        .and_then(Path::file_name)
                        .and_then(|v| v.to_str())
                        .unwrap_or("");
                    format!("已保存到访达的“下载”文件夹 · {name}")
                } else {
                    "下载未完成".to_owned()
                };
                let _ = done.send_event(Message::Page(id, json!({"download":message})));
            })
            .with_document_title_changed_handler(move |s| {
                let _ = title.send_event(Message::Page(
                    id,
                    json!({"title":s.chars().take(200).collect::<String>()}),
                ));
            })
            .with_on_page_load_handler(move |stage, url| {
                let _ = load.send_event(Message::Page(
                    id,
                    json!({"url":url,"loading":matches!(stage,PageLoadEvent::Started)}),
                ));
            })
            .with_new_window_req_handler(move |url, _| {
                if web_address(&url) {
                    let _ = popup.send_event(Message::Page(id, json!({"newTab":url})));
                }
                NewWindowResponse::Deny
            })
            .build_as_child(window)
            .map_err(|e| e.to_string())?;
        // Input inside a child WebView never reaches the shell's pointerdown
        // handler. The callback belongs to this controller and dies with it.
        use wry::WebViewExtWindows;
        let events = self.proxy.clone();
        let handler = webview2_com::FocusChangedEventHandler::create(Box::new(move |_, _| {
            let _ = events.send_event(Message::BrowserFocused(id));
            Ok(())
        }));
        unsafe {
            let _ = view.controller().add_GotFocus(&handler, &mut 0);
        }
        self.tabs.insert(id, view);
        Ok(())
    }

    pub fn is_active(&self, id: u64) -> bool {
        self.active == Some(id)
    }

    // Only the foreground tab has a visible child HWND. Hide native content
    // while showing a shell overlay so web content cannot cover system menus.
    fn show(&mut self, id: Option<u64>, data: &Value) -> Result<(), String> {
        if self.active != id {
            if let Some(view) = self.active.and_then(|i| self.tabs.get(&i)) {
                view.set_visible(false).map_err(|e| e.to_string())?;
            }
            self.active = None;
        }
        if let Some(view) = id.and_then(|i| self.tabs.get(&i)) {
            view.set_bounds(bounds(data)).map_err(|e| e.to_string())?;
            if self.active.is_none() {
                view.set_visible(true).map_err(|e| e.to_string())?;
                self.active = id;
            }
        }
        Ok(())
    }

    pub fn update(&self, id: u64, mut change: Value) -> Option<Value> {
        let view = self.tabs.get(&id)?;
        change["id"] = json!(id);
        change["back"] = json!(view.can_go_back().unwrap_or(false));
        change["forward"] = json!(view.can_go_forward().unwrap_or(false));
        Some(change)
    }

    pub fn handle(&mut self, window: &Window, action: &str, data: &Value) -> Reply {
        let id = data["id"].as_u64().unwrap_or_default();
        match action {
            "web.navigate" => {
                let url = data["url"]
                    .as_str()
                    .filter(|s| web_address(s))
                    .ok_or("仅支持 HTTP 或 HTTPS 网页")?;
                if let Some(view) = self.tabs.get(&id) {
                    view.load_url(url).map_err(|e| e.to_string())?;
                } else {
                    self.create(window, id, url, data)?;
                }
                if data["show"] == true {
                    self.show(Some(id), data)?;
                }
            }
            "web.layout" => self.show((id != 0).then_some(id), data)?,
            "web.close" => {
                if self.active == Some(id) {
                    self.show(None, data)?;
                }
                self.tabs.remove(&id);
            }
            "web.clear" => {
                self.active = None;
                self.tabs.clear();
            }
            _ => {
                let view = self.tabs.get(&id).ok_or("标签页已关闭")?;
                match action {
                    "web.back" => view.go_back(),
                    "web.forward" => view.go_forward(),
                    "web.reload" => view.reload(),
                    _ => return Err("未知浏览器操作".into()),
                }
                .map_err(|e| e.to_string())?;
            }
        }
        Ok(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_rejects_devices_and_streams() {
        for item in [
            "..",
            "aux.txt",
            "NUL",
            "COM1.png",
            "LPT².doc",
            "a.txt:secret",
            "x.",
            "a?.pdf",
            "image\u{202e}exe",
        ] {
            assert!(download_name(Path::new(item)).is_err(), "{item}");
        }
    }

    #[test]
    fn download_uses_library_and_deduplicates_names() {
        let root = std::env::temp_dir().join(format!("browser-test-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let existing = root.join("report.pdf");
        std::fs::File::create_new(&existing).unwrap();
        let mut downloads = Downloads::default();
        let first = downloads
            .reserve(&root, Path::new(r"C:\Users\Other\Downloads\report.pdf"), 1)
            .unwrap();
        assert_eq!(first, root.join("report (1).pdf"));
        let second = downloads
            .reserve(&root, Path::new(r"..\..\report.pdf"), 2)
            .unwrap();
        assert_eq!(second, root.join("report (2).pdf"));
        downloads.finish(1, Some(&first));
        downloads.finish(2, None);
        assert!(downloads.0.is_empty());
        std::fs::remove_file(existing).unwrap();
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn address_filter() {
        for denied in [
            "luma://localhost/",
            "https://luma.localhost/",
            "file:///C:/test",
            "javascript:void(0)",
            "https://name:p@example.com",
            "data:text/html,test",
        ] {
            assert!(!super::web_address(denied));
        }
        assert!(super::web_address("https://www.rust-lang.org/zh-CN/"));
        assert!(super::web_address("http://[::1]:8000"));
    }
}
