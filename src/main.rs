#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod activity;
mod animations;
mod assistant_tools;
mod audio;
mod brightness;
mod browser;
mod bundled;
mod creative;
mod cursor;
mod desktop_files;
mod desktop_links;
mod devices;
mod dimmer;
mod display;
mod documents;
mod edges;
mod finder;
mod layers;
mod macapps;
mod mail;
mod maps;
mod nativefx;
mod network;
mod platform;
mod services;
mod session;
mod shell_guard;
mod shortcuts;
mod stack_windows;
mod stage;
mod startup;
mod store;
mod system;
mod taskbar;
mod thumbnail;
mod tray;
mod utilities;
mod wallpapers;
mod workbench;
mod workflow;

use serde_json::{json, Value};
use std::{borrow::Cow, path::PathBuf, ptr::null_mut, thread};
use tao::{
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::windows::{EventLoopBuilderExtWindows, IconExtWindows, WindowExtWindows},
    window::{Fullscreen, Icon, WindowBuilder},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE},
    System::Threading::CreateMutexW,
    UI::WindowsAndMessaging::{
        FindWindowW, IsIconic, MessageBoxW, PostMessageW, RegisterWindowMessageW,
        SetForegroundWindow, ShowWindowAsync, MB_ICONERROR, MSG, SW_RESTORE,
    },
};
use wry::{
    http::Response, NewWindowResponse, WebContext, WebViewBuilder, WebViewBuilderExtWindows,
};

type Reply = Result<Value, String>;
type EventProxy = EventLoopProxy<Message>;
enum Message {
    FileDrop(Vec<PathBuf>),
    Mirror {
        active: bool,
        menu: bool,
        offset: f64,
        reveal_title: bool,
    },
    Edge(Value),
    WindowsChanged,
    LayoutChanged,
    BrowserFocused(u64),
    Shortcut(&'static str),
    Request(u64, String, Value),
    Done(u64, Reply),
    Page(u64, Value),
}

fn asset(path: &str) -> Response<Cow<'static, [u8]>> {
    let (content_type, body): (&str, &'static [u8]) = match path {
        "/activity.js" => ("text/javascript", include_bytes!("../ui/activity.js")),
        "/activity.css" => ("text/css", include_bytes!("../ui/activity.css")),
        "/utilities.js" => ("text/javascript", include_bytes!("../ui/utilities.js")),
        "/utilities.css" => ("text/css", include_bytes!("../ui/utilities.css")),
        "/notifications.js" => ("text/javascript", include_bytes!("../ui/notifications.js")),
        "/creative.js" => ("text/javascript", include_bytes!("../ui/creative.js")),
        "/studio.js" => ("text/javascript", include_bytes!("../ui/studio.js")),
        "/workbench.js" => ("text/javascript", include_bytes!("../ui/workbench.js")),
        "/assistant-tools.js" => (
            "text/javascript",
            include_bytes!("../ui/assistant-tools.js"),
        ),
        "/notifications.css" => ("text/css", include_bytes!("../ui/notifications.css")),
        "/creative.css" => ("text/css", include_bytes!("../ui/creative.css")),
        "/studio.css" => ("text/css", include_bytes!("../ui/studio.css")),
        "/workbench.css" => ("text/css", include_bytes!("../ui/workbench.css")),
        "/assistant-tools.css" => ("text/css", include_bytes!("../ui/assistant-tools.css")),
        "/workflows.js" => ("text/javascript", include_bytes!("../ui/workflows.js")),
        "/leisure.js" => ("text/javascript", include_bytes!("../ui/leisure.js")),
        "/workflows.css" => ("text/css", include_bytes!("../ui/workflows.css")),
        "/leisure.css" => ("text/css", include_bytes!("../ui/leisure.css")),
        "/services.js" => ("text/javascript", include_bytes!("../ui/services.js")),
        "/channels.js" => ("text/javascript", include_bytes!("../ui/channels.js")),
        "/services.css" => ("text/css", include_bytes!("../ui/services.css")),
        "/channels.css" => ("text/css", include_bytes!("../ui/channels.css")),
        "/native-motion.js" => ("text/javascript", include_bytes!("../ui/native-motion.js")),
        "/stage.js" => ("text/javascript", include_bytes!("../ui/stage.js")),
        "/stage.css" => ("text/css", include_bytes!("../ui/stage.css")),
        "/store.js" => ("text/javascript", include_bytes!("../ui/store.js")),
        "/store.css" => ("text/css", include_bytes!("../ui/store.css")),
        "/maps.js" => ("text/javascript", include_bytes!("../ui/maps.js")),
        "/maps.css" => ("text/css", include_bytes!("../ui/maps.css")),
        "/motion.js" => ("text/javascript", include_bytes!("../ui/motion.js")),
        "/layers.js" => ("text/javascript", include_bytes!("../ui/layers.js")),
        "/catalog.js" => ("text/javascript", include_bytes!("../ui/catalog.js")),
        "/cursor.css" => ("text/css", include_bytes!("../ui/cursor.css")),
        "/glass.js" => ("text/javascript", include_bytes!("../ui/glass.js")),
        "/glass.css" => ("text/css", include_bytes!("../ui/glass.css")),
        "/devices.js" => ("text/javascript", include_bytes!("../ui/devices.js")),
        "/devices.css" => ("text/css", include_bytes!("../ui/devices.css")),
        "/network.js" => ("text/javascript", include_bytes!("../ui/network.js")),
        "/network.css" => ("text/css", include_bytes!("../ui/network.css")),
        "/wifi.js" => ("text/javascript", include_bytes!("../ui/wifi.js")),
        "/wifi.css" => ("text/css", include_bytes!("../ui/wifi.css")),
        "/preferences.js" => ("text/javascript", include_bytes!("../ui/preferences.js")),
        "/preferences.css" => ("text/css", include_bytes!("../ui/preferences.css")),
        "/wallpapers.js" => ("text/javascript", include_bytes!("../ui/wallpapers.js")),
        "/dock-layout.js" => ("text/javascript", include_bytes!("../ui/dock-layout.js")),
        "/" => (
            "text/html; charset=utf-8",
            include_bytes!("../ui/index.html"),
        ),
        "/edges" => (
            "text/html; charset=utf-8",
            include_bytes!("../ui/edges.html"),
        ),
        "/macapps.js" => ("text/javascript", include_bytes!("../ui/macapps.js")),
        "/macapps.css" => ("text/css", include_bytes!("../ui/macapps.css")),
        "/spaces.js" => ("text/javascript", include_bytes!("../ui/spaces.js")),
        "/spaces.css" => ("text/css", include_bytes!("../ui/spaces.css")),
        "/artwork.js" => ("text/javascript", include_bytes!("../ui/artwork.js")),
        "/artwork.css" => ("text/css", include_bytes!("../ui/artwork.css")),
        "/weather.js" => ("text/javascript", include_bytes!("../ui/weather.js")),
        "/weather.css" => ("text/css", include_bytes!("../ui/weather.css")),
        "/suite.js" => ("text/javascript", include_bytes!("../ui/suite.js")),
        "/suite.css" => ("text/css", include_bytes!("../ui/suite.css")),
        "/media.js" => ("text/javascript", include_bytes!("../ui/media.js")),
        "/media.css" => ("text/css", include_bytes!("../ui/media.css")),
        "/mail.js" => ("text/javascript", include_bytes!("../ui/mail.js")),
        "/mail.css" => ("text/css", include_bytes!("../ui/mail.css")),
        "/desktop.js" => ("text/javascript", include_bytes!("../ui/desktop.js")),
        "/desktop.css" => ("text/css", include_bytes!("../ui/desktop.css")),
        "/edges.js" => ("text/javascript", include_bytes!("../ui/edges.js")),
        "/coast.png" => ("image/png", include_bytes!("../assets/coast.png")),
        "/wave.svg" => ("image/svg+xml", include_bytes!("../assets/wave.svg")),
        "/style.css" => ("text/css", include_bytes!("../ui/style.css")),
        "/finder.css" => ("text/css", include_bytes!("../ui/finder.css")),
        "/apps.css" => ("text/css", include_bytes!("../ui/apps.css")),
        "/icons.js" => ("text/javascript", include_bytes!("../ui/icons.js")),
        "/finder.js" => ("text/javascript", include_bytes!("../ui/finder.js")),
        "/shell.js" => ("text/javascript", include_bytes!("../ui/shell.js")),
        "/apps.js" => ("text/javascript", include_bytes!("../ui/apps.js")),
        "/extras.js" => ("text/javascript", include_bytes!("../ui/extras.js")),
        "/extras.css" => ("text/css", include_bytes!("../ui/extras.css")),
        "/common.js" => ("text/javascript", include_bytes!("../ui/common.js")),
        _ => match wallpapers::image(path) {
            Some(asset) => asset,
            None => {
                return Response::builder()
                    .status(404)
                    .body(Cow::Borrowed(&[][..]))
                    .unwrap()
            }
        },
    };
    const POLICY: &str = concat!(
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; ",
        "img-src 'self' data: blob:; base-uri 'none'; object-src 'none'; ",
        "connect-src https://api.open-meteo.com https://geocoding-api.open-meteo.com; ",
        "media-src blob: data:; frame-src 'none'; frame-ancestors 'none'; form-action 'none'"
    );
    Response::builder()
        .header("Content-Type", content_type)
        .header("Cache-Control", "no-store")
        .header("Content-Security-Policy", POLICY)
        .body(Cow::Borrowed(body))
        .unwrap()
}

fn main() {
    // Installer diagnostics do not join a running session or change the desktop.
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--check-dependencies")) {
        std::process::exit(bundled::check());
    }
    let _installed = bundled::installation_lock();
    if std::env::args().nth(1).as_deref() == Some("--cursor-session") {
        return cursor::helper();
    }
    if std::env::args().nth(1).as_deref() == Some("--taskbar-session") {
        return shell_guard::helper(shell_guard::Effect::Taskbar);
    }
    if std::env::args().nth(1).as_deref() == Some("--animation-session") {
        return shell_guard::helper(shell_guard::Effect::Animations);
    }
    if let Err(err) = run() {
        let text: Vec<u16> =
            format!("无法启动 nearlyMac，请确认已安装 Microsoft Edge WebView2 运行时。\n\n{err}\0")
                .encode_utf16()
                .collect();
        unsafe {
            MessageBoxW(
                null_mut(),
                text.as_ptr(),
                windows_sys::w!("nearlyMac 桌面"),
                MB_ICONERROR,
            );
        }
    }
}

struct Session(HANDLE);

impl Drop for Session {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}

// Prevent two desktop layers fighting for focus and the same WebView2 profile.
fn single_instance(
    preview: bool,
    message: u32,
    open: Option<&str>,
) -> std::io::Result<Option<Session>> {
    unsafe {
        let handle = CreateMutexW(
            std::ptr::null(),
            0,
            if preview {
                windows_sys::w!("Local\\LumaDesktop-Preview")
            } else {
                windows_sys::w!("Local\\LumaDesktop-53262cc2")
            },
        );
        if handle.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        let lock = Session(handle);
        if GetLastError() != ERROR_ALREADY_EXISTS {
            return Ok(Some(lock));
        }
        let hwnd = FindWindowW(
            std::ptr::null(),
            if preview {
                windows_sys::w!("nearlyMac 预览")
            } else {
                windows_sys::w!("nearlyMac 桌面")
            },
        );
        if !hwnd.is_null() {
            if IsIconic(hwnd) != 0 {
                ShowWindowAsync(hwnd, SW_RESTORE);
            }
            SetForegroundWindow(hwnd);
            if let Some(id) = open.filter(|_| message != 0) {
                let (w, l) = launch_parts(id);
                PostMessageW(hwnd, message, w, l);
            }
        } else if !preview {
            MessageBoxW(
                null_mut(),
                windows_sys::w!(
                    "桌面已在运行。请先从当前桌面的启动台退出美化层，再打开 nearlyMac。"
                ),
                windows_sys::w!("nearlyMac"),
                0,
            );
        }
        Ok(None)
    }
}

// A shortcut carries a fixed catalogue key. No command line, path or URL
// crosses the instance boundary. This program targets x64 Windows only.
fn launch_parts(id: &str) -> (usize, isize) {
    if let Some(key) = id.strip_prefix("app-") {
        return (0, u64::from_str_radix(key, 16).unwrap_or_default() as isize);
    }
    let mut name = [0u8; 16];
    name[..id.len()].copy_from_slice(id.as_bytes());
    (
        u64::from_le_bytes(name[..8].try_into().unwrap()) as usize,
        i64::from_le_bytes(name[8..].try_into().unwrap()) as isize,
    )
}
fn launch_key(w: usize, l: isize) -> Option<String> {
    let id = if w == 0 {
        format!("app-{:016x}", l as u64)
    } else {
        let name = [w.to_le_bytes(), l.to_le_bytes()].concat();
        std::str::from_utf8(&name)
            .ok()?
            .trim_end_matches('\0')
            .to_string()
    };
    desktop_links::valid_id(&id).then_some(id)
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let windowed = std::env::args().any(|a| a == "--windowed");
    let preview = windowed || std::env::args().any(|a| a == "--preview");
    let requested = std::env::args()
        .skip_while(|a| a != "--open-app")
        .nth(1)
        .filter(|id| desktop_links::valid_id(id));
    let launch_msg = unsafe { RegisterWindowMessageW(windows_sys::w!("nearlyMac.OpenApp.03")) };
    let Some(_session) = single_instance(preview, launch_msg, requested.as_deref())? else {
        return Ok(());
    };
    let _fullscreen = if windowed {
        None
    } else {
        unsafe {
            let handle = CreateMutexW(
                std::ptr::null(),
                0,
                windows_sys::w!("Local\\nearlyMac.SingleDesktop"),
            );
            if handle.is_null() {
                return Err(std::io::Error::last_os_error().into());
            }
            let desktop = Session(handle);
            if GetLastError() == ERROR_ALREADY_EXISTS {
                MessageBoxW(
                    null_mut(),
                    windows_sys::w!(
                        "请先在当前桌面的启动台中退出 nearlyMac，再切换正式版或全屏预览。"
                    ),
                    windows_sys::w!("nearlyMac"),
                    0,
                );
                return Ok(());
            }
            Some(desktop)
        }
    };
    let queue = std::rc::Rc::new(std::cell::RefCell::new(
        requested.into_iter().collect::<Vec<_>>(),
    ));
    let incoming = queue.clone();
    let mut builder = EventLoopBuilder::<Message>::with_user_event();
    builder.with_msg_hook(move |raw| {
        let m = unsafe { &*(raw as *const MSG) };
        if m.message == launch_msg && launch_msg != 0 {
            if let Some(key) = launch_key(m.wParam, m.lParam) {
                incoming.borrow_mut().push(key);
            }
            return true;
        }
        false
    });
    let event_loop = builder.build();
    let proxy = event_loop.create_proxy();
    let win = WindowBuilder::new()
        .with_title(if preview {
            "nearlyMac 预览"
        } else {
            "nearlyMac 桌面"
        })
        .with_visible(false)
        .with_window_icon(Icon::from_resource(1, None).ok())
        .with_decorations(windowed)
        .with_inner_size(tao::dpi::LogicalSize::new(1220, 760))
        .with_min_inner_size(tao::dpi::LogicalSize::new(640, 440))
        .with_fullscreen((!windowed).then_some(Fullscreen::Borderless(None)))
        .build(&event_loop)?;

    let app_data = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("找不到本地应用数据目录")?)
        .join("LumaDesktop");
    let folder = if preview {
        app_data.join("Preview")
    } else {
        app_data.clone()
    };
    std::fs::create_dir_all(&folder)?;
    let diagnostic = preview && std::env::args().any(|a| a == "--diagnostics");
    let mut previous_report = Value::Null;
    let library = finder::library_dir("home");
    let mut context = WebContext::new(Some(folder.join("Shell")));
    let mut web =
        browser::Browser::new(WebContext::new(Some(folder.join("Browser"))), proxy.clone());
    let channel = proxy.clone();
    let drops = proxy.clone();
    let shell = WebViewBuilder::new_with_web_context(&mut context)
        .with_custom_protocol("luma".into(), |_, req| asset(req.uri().path()))
        .with_https_scheme(true)
        .with_url("luma://localhost/")
        .with_navigation_handler(|s| {
            matches!(s.as_str(), "https://luma.localhost/" | "luma://localhost/")
        })
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_browser_accelerator_keys(false)
        .with_hotkeys_zoom(false)
        .with_default_context_menus(false)
        .with_devtools(cfg!(debug_assertions))
        .with_background_color((33, 56, 94, 255))
        .with_drag_drop_handler(move |event| {
            if let wry::DragDropEvent::Drop { paths, .. } = event {
                if !paths.is_empty() {
                    let _ = drops.send_event(Message::FileDrop(paths));
                }
            }
            true
        })
        .with_ipc_handler(move |req| {
            if req.uri().host() != Some("luma.localhost") || req.uri().scheme_str() != Some("https")
            {
                return;
            }
            if let Ok((id, action, data)) = serde_json::from_str::<(u64, String, Value)>(req.body())
            {
                let _ = channel.send_event(Message::Request(id, action, data));
            }
        })
        .build(&win)?;
    let mut edges = if !windowed {
        edges::Edges::new(&event_loop, &mut context, proxy.clone()).ok()
    } else {
        None
    };
    // Establish the host's desktop region before its first frame. A framed
    // preview stays an ordinary window, independent of all external windows.
    let mut stack = (!windowed).then(|| layers::Layers::new(win.hwnd() as _));
    win.set_visible(true);
    if !stack.as_ref().is_some_and(layers::Layers::native_in_front) {
        win.set_focus();
    }
    let mut startup_state = if preview { Ok(false) } else { startup::init() };
    let mut refresh_at = std::time::Instant::now();
    let mut keys = (false, false);
    let mut taskbar = shell_guard::Guard::new(shell_guard::Effect::Taskbar);
    let mut animations = shell_guard::Guard::new(shell_guard::Effect::Animations);
    let mut hide_taskbar = false;
    let mut pause_animations = false;
    let mut cursor = cursor::Cursor::new();
    let mut mac_cursor = false;
    let mut shake = cursor::Shake::new();
    let mut shake_enabled = false;
    let mut enlarged = false;
    let mut sample_at = refresh_at;
    let mut dimmer = dimmer::Dimmer::new();
    let mut monitor_check = refresh_at;
    let mut pending_files = None;
    let mut drop_id = 0u64;
    let mut ready = false;
    let mut watch = (!windowed).then(|| nativefx::Watch::new(proxy.clone()));
    let mut layout_pending = false;
    let mut layout_at = refresh_at;
    event_loop.run(move |e, _, flow| {
        let now=std::time::Instant::now();
        if now>=refresh_at || (layout_pending && now>=layout_at) {
            if let Some(layers)=stack.as_mut(){
                if layout_pending{nativefx::Watch::acknowledge_layout();}
                layout_pending=false;
                layers.refresh();
                layout_at=now+std::time::Duration::from_millis(8);
                if let Some(b)=edges.as_mut(){
                    b.occlude_menu(layers.menu_gaps((29.*win.scale_factor()).round() as i32));
                    if now<refresh_at {b.update(&win);}
                }
            }
        }
        if ready && !queue.borrow().is_empty(){
            let requests=std::mem::take(&mut *queue.borrow_mut());
            for key in requests{let _=shell.evaluate_script(&format!("window.openApp?.({})",json!(key)));}
        }
        if now>=monitor_check{
            let _=dimmer.update();
            monitor_check=now+std::time::Duration::from_secs(1);
        }
        if now>=refresh_at {
            nativefx::expire_stalled();
            if let Some(b)=edges.as_mut(){
                b.update(&win);
                if diagnostic {
                    let report=b.report();
                    if previous_report!=report {
                        let _=std::fs::write(folder.join("edge-status.json"),report.to_string());
                        previous_report=report;
                    }
                }
            }
            // The edge surface is ready before indexing every Start Menu icon.
            let managing=!preview && edges.as_ref().is_some_and(|b|b.is_active()) && !win.is_minimized();
            if let Err(e)=taskbar.update(managing && hide_taskbar) {
               let _=shell.evaluate_script(&format!("toast({})",json!(e)));
            }
            if let Err(e)=animations.update(managing && pause_animations) {
               let _=shell.evaluate_script(&format!("toast({})",json!(e)));
            }
            if let Err(e)=cursor.update(!preview && mac_cursor && !win.is_minimized()) {
                mac_cursor=false;
                let _=shell.evaluate_script(&format!("toast({})",json!(e)));
            }
            if !preview && (keys.0||keys.1){
                let switcher=keys.1&&edges.as_ref().is_some_and(|b|b.is_active());
                if shortcuts::configure(keys.0,switcher,proxy.clone()).is_err() {
                    keys=(false,false);
                    let _=shell.evaluate_script("toast('快捷键不可用，已恢复 Windows 切换器')");
                }
            }
            refresh_at=now+std::time::Duration::from_millis(if edges.as_ref().is_some_and(|b|b.immersive()){60}else{180});
        }
        // Keep gesture sampling independent of the slower shell/monitor checks.
        let detect = mac_cursor && shake_enabled && !win.is_minimized();
        if (detect && now >= sample_at) || (!detect && enlarged) {
            let large = detect && shake.sample();
            if large != enlarged {
                enlarged = large;
                if !preview {
                    if let Err(e) = cursor.enlarge(large) {
                        let _=shell.evaluate_script(&format!("toast({})",json!(e)));
                    }
                }
                let _ = shell.evaluate_script(&format!("document.body.classList.toggle('shake-pointer',{large})"));
                if let Some(b)=edges.as_ref() { b.paint(&json!({"shakePointer":large})); }
            }
            sample_at = now + std::time::Duration::from_millis(25);
        }
        let mut wake=if detect { refresh_at.min(sample_at) } else { refresh_at };
        if layout_pending{wake=wake.min(layout_at);}
        *flow=ControlFlow::WaitUntil(wake);
        let front=||{
            if win.is_minimized(){win.set_minimized(false);}
            unsafe{SetForegroundWindow(win.hwnd() as _);}
            win.set_focus();
            let _=shell.focus();
        };
        match e {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                window_id,..
            } if window_id==win.id() => {let _=shell.evaluate_script("window.requestExit ? requestExit() : window.ipc.postMessage('[0,\"quit\",{}]')");},
            Event::LoopDestroyed=>{
                nativefx::cancel();
                watch.take();
                stack.take();
                if let Some(b)=edges.as_mut(){b.release();}
                if diagnostic {
                    let _=std::fs::write(folder.join("edge-status.json"),r#"{"active":false,"visible":false}"#);
                }
                shortcuts::shutdown();
                display::shutdown();
                taskbar.release();
                animations.release();
                let _=cursor.update(false);
                let _=dimmer.set(100);
                system::restore_windows();
                macapps::shutdown();
            },
            Event::UserEvent(msg) => match msg {
                Message::LayoutChanged=>{
                    layout_pending=true;
                    *flow=ControlFlow::WaitUntil(wake.min(layout_at));
                }
                Message::BrowserFocused(id)=>{
                    if stack.is_some()&&web.is_active(id)&&unsafe{windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow()}==win.hwnd() as _{
                        let _=shell.evaluate_script("WindowLayers.activateBrowser()");
                    }
                }
                Message::WindowsChanged=>{
                    refresh_at=now;
                    *flow=ControlFlow::Poll;
                    if ready && edges.as_ref().is_some_and(|b|b.is_active()){
                        let _=shell.evaluate_script("window.windowChanged?.()");
                    }
                },
                Message::FileDrop(paths)=>{
                    drop_id+=1;
                    let request=json!({"id":drop_id,"count":paths.len(),"name":paths[0].file_name().map(|n|n.to_string_lossy())});
                    pending_files=Some(paths);
                    let _=shell.evaluate_script(&format!("window.askImport?.({request})"));
                }
                Message::Mirror{active,menu,offset,reveal_title}=>{
                    let _=shell.evaluate_script(&format!("window.setCompanion?.({active},{menu},{offset},{reveal_title})"));
                }
                Message::Shortcut(k)=>{
                    if k=="desktop"{front();}
                    let order=if matches!(k,"next"|"prev"){
                        stack.as_mut().map(|s|{s.refresh();s.switch_order()}).unwrap_or_default()
                    }else{Vec::new()};
                    let _=shell.evaluate_script(&format!("window.shortcut?.({},{})",json!(k),json!(order)));
                }
                Message::Edge(mut v)=>{
                    if let Some(b)=edges.as_mut(){
                        if v["action"]=="dock" {
                            let mut foreground=system::foreground_id();
                            if let Some(s)=stack.as_mut(){
                                s.refresh();
                                if foreground=="desktop"&&s.native_in_front(){foreground.clear();}
                            }
                            v["foreground"]=json!(foreground);
                        }
                        b.control(&v);
                        if v["ready"]==true {let _=shell.evaluate_script("window.sendBars?.(true)");}
                        if v["action"].is_string(){let _=shell.evaluate_script(&format!("window.edgeAction?.({v})"));}
                        b.update(&win);
                    }
                }
                Message::Page(id, event) => {
                    if let Some(update) = web.update(id, event) {
                        let _ = shell.evaluate_script(&format!("window.webUpdate?.({update})"));
                    }
                }
                Message::Done(id, result) => {
                    let msg = match result {
                        Ok(v) => json!([id, true, v]),
                        Err(e) => json!([id, false, e]),
                    };
                    let _ = shell.evaluate_script(&format!("window.reply?.(...{msg})"));
                }
                Message::Request(id, action, data) => {
                    let send = proxy.clone();
                    let finish = move |result| {
                        let _ = send.send_event(Message::Done(id, result));
                    };
                    match action.as_str() {
                        "layers" if id==0=>{
                            if let Some(s)=stack.as_mut(){
                                s.update(&data,win.scale_factor());
                                if let Some(b)=edges.as_mut(){
                                    b.occlude_menu(s.menu_gaps((29.*win.scale_factor()).round() as i32));
                                }
                            }
                        }
                        "desktop.ready"=>{ready=true;refresh_at=now;finish(Ok(Value::Null));}
                        "desktop.session" if id!=0=>{
                            thread::spawn(move||finish(session::request(&data,preview)));
                        }
                        "desktop.openAppData" => {
                            let root = app_data.clone();
                            thread::spawn(move || finish(system::open_app_data(&root)));
                        }
                        s if s.starts_with("activity.")=>{thread::spawn(move||finish(activity::handle(&action,&data)));},
                        s if s.starts_with("creative.")=>{thread::spawn(move||finish(creative::handle(&action,&data)));},
                        s if s.starts_with("bench.")=>{thread::spawn(move||finish(workbench::handle(&action,&data)));},
                        s if s.starts_with("service.")=>{thread::spawn(move||finish(services::handle(&action,&data)));},
                        s if s.starts_with("store.")=>{thread::spawn(move||finish(store::handle(&action,&data)));},
                        s if s.starts_with("maps.")=>{thread::spawn(move||finish(maps::handle(&action,&data)));},
                        s if s.starts_with("assist.")=>{thread::spawn(move||finish(assistant_tools::handle(&action,&data)));},
                        s if s.starts_with("workflow.")=>{thread::spawn(move||finish(workflow::handle(&action,&data)));},
                        s if s.starts_with("utilities.")=>{thread::spawn(move||finish(utilities::handle(&action,&data)));},
                        "brightness.get"|"brightness.set"=>{thread::spawn(move||finish(brightness::handle(&action,&data)));}
                        "desktop.shortcut"|"desktop.links"=>{thread::spawn(move||finish(desktop_links::handle(&action,&data)));}
                        "desktop.import"=>{
                            if data["id"]==drop_id{
                                if let Some(paths)=pending_files.take(){
                                    thread::spawn(move||finish(desktop_files::import(paths)));
                                }else{finish(Err("请重新拖入文件".into()));}
                            }else{finish(Err("拖入的文件已变化，请重新确认".into()));}
                        }
                        "dim.get"=>finish(Ok(json!({"level":dimmer.level()}))),
                        "dim.set"=>finish(match data["level"].as_u64() {
                            Some(level @ 0..=100)=>dimmer.set(level as u8).map(|_|json!({"level":dimmer.level()})),
                            _=>Err("软件调光亮度必须在 0 到 100 之间".into()),
                        }),
                        "quit" => {
                            taskbar.release();
                            animations.release();
                            if let Some(b)=edges.as_mut(){b.release();}
                            if diagnostic {let _=std::fs::write(folder.join("edge-status.json"),r#"{"active":false,"visible":false}"#);}
                            *flow=ControlFlow::Exit;
                        },
                        s if s.starts_with("display.")=>{thread::spawn(move||finish(display::handle(&action,&data)));},
                        s if s.starts_with("network.")=>{thread::spawn(move||finish(network::handle(&action,&data)));},
                        s if s.starts_with("devices.")=>{thread::spawn(move||finish(devices::handle(&action,&data)));},
                        "minimize" => {
                            if let Some(b)=edges.as_mut(){b.pause();}
                            taskbar.release();
                            animations.release();
                            win.set_minimized(true);
                            finish(Ok(Value::Null))
                        }
                        "raise"=>{front();if let Some(b)=edges.as_mut(){b.update(&win);}finish(Ok(Value::Null))},
                        "shortcuts"=>{
                            if preview {finish(Ok(Value::Null))}
                            else{
                                keys=(data["desktop"]==true,data["switcher"]==true);
                                let switcher=keys.1&&edges.as_ref().is_some_and(|b|b.is_active());
                                let result=shortcuts::configure(keys.0,switcher,proxy.clone());
                                if result.is_err(){keys=(false,false);}
                                finish(result.map(|_|Value::Null))
                            }
                        },
                        "cursor"=>{
                            mac_cursor=data["enabled"]==true;
                            shake_enabled=data["shake"]==true;
                            shake=cursor::Shake::new();
                            sample_at=now;
                            refresh_at=now;
                            finish(Ok(Value::Null))
                        },
                        "bars"=>{
                            if let Some(b)=edges.as_mut(){
                                hide_taskbar=data["taskbar"]==true;
                                pause_animations=data["pauseAnimations"]==true;
                                refresh_at=now;
                                b.configure(&data);
                                if data.get("dock").is_some(){b.paint(&data);}
                                b.update(&win);finish(Ok(b.report()));
                            }else{finish(Ok(Value::Null))}
                        },
                        "switchBox"=>{if let Some(b)=edges.as_ref(){b.paint(&data);}finish(Ok(Value::Null))},
                        "windowMotion"=>{
                            if let Some(request)=edges.as_ref().and_then(|b|b.transition(&data)){
                                thread::spawn(move || finish(Ok(Value::Bool(request.run()))));
                            }else{finish(Ok(Value::Bool(false)))}
                        },
                        "stopMotion"=>{nativefx::cancel();finish(Ok(Value::Null))},
                        "tray"|"tray.activate"=>{thread::spawn(move||finish(tray::handle(&action,&data)));},
                        "account"|"contact"|"preferences"=>{thread::spawn(move||finish(platform::handle(&action,&data)));},
                        "document.open"|"document.save"=>{thread::spawn(move||finish(documents::handle(&action,&data)));},
                        s if s.starts_with("mail.")=>{thread::spawn(move||finish(mail::handle(&action,&data)));},
                        s if s.starts_with("mac.")=>macapps::dispatch(action, data, finish),
                        "config" => finish(Ok(json!({
                            "library":library.as_ref().ok(),
                            "libraryError":library.as_ref().err(),
                            "startup":startup_state.as_ref().copied().unwrap_or(false),
                            "startupError":startup_state.as_ref().err(),
                            "edges":edges.is_some(),
                            "layers":stack.is_some(),
                            "windowed":windowed,
                            "preview":preview
                        }))),
                        "volume" => finish(
                            audio::volume(&data).map_err(|_| "没有可用的音频输出设备".to_owned()),
                        ),
                        "startup" => {
                            if preview {
                                finish(Err("预览模式下不修改登录项".into()));
                            } else {
                                startup_state = startup::set(data["enabled"] == true);
                                finish(startup_state.clone().map(Value::Bool));
                            }
                        }
                        "windows" | "apps" | "appIcons" | "launch" | "open" | "status" | "toggleWindow" | "focus" => {
                            thread::spawn(move || finish(system::handle(&action, &data)));
                        }
                        s if s.starts_with("finder.") => {
                            thread::spawn(move || finish(finder::handle(&action, &data)));
                        }
                        s if s.starts_with("web.") => finish(web.handle(&win, &action, &data)),
                        _ => finish(system::handle(&action, &data)),
                    }
                }
            },
            _ => (),
        }
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn shortcut_messages_keep_the_full_app_key() {
        for id in [
            "finder",
            "reminders",
            "app-ffffffffffffffff",
            "app-0000000000000001",
        ] {
            let (w, l) = super::launch_parts(id);
            assert_eq!(super::launch_key(w, l).as_deref(), Some(id));
        }
        let (w, l) = super::launch_parts("unknown");
        assert!(super::launch_key(w, l).is_none());
    }

    #[test]
    fn shell_resources_are_all_packaged() {
        let html = concat!(
            include_str!("../ui/index.html"),
            include_str!("../ui/edges.html")
        );
        for marker in ["src=\"", "href=\""] {
            for block in html.split(marker).skip(1) {
                let path = block.split('"').next().unwrap();
                let res = super::asset(&format!("/{path}"));
                assert_eq!(res.status(), 200, "missing: {path}");
                assert!(!res.body().is_empty(), "empty: {path}");
            }
        }
        assert!(super::asset("/coast.png").body().starts_with(b"\x89PNG"));
    }

    #[test]
    fn only_embedded_files() {
        assert_eq!(super::asset("/").status(), 200);
        assert_eq!(super::asset("/../Cargo.toml").status(), 404);
        assert!(super::asset("/")
            .headers()
            .contains_key("Content-Security-Policy"));
    }
}
