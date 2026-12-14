//! Windows services for the local desktop. Never forward a client path, URI or
//! command to the shell. Launchpad IDs reference items enumerated here by Windows.
mod identity;
mod terminal;

use std::{
    collections::{hash_map::DefaultHasher, HashMap},
    hash::{Hash, Hasher},
    mem::size_of,
    ptr::{null, null_mut},
    sync::{LazyLock, Mutex, OnceLock},
};

use base64::prelude::*;
use serde_json::{json, Value};
use windows::{
    core::Interface,
    Win32::UI::Shell::{
        BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, IShellItemImageFactory,
        SHCreateItemFromIDList, SHGetKnownFolderItem, KF_FLAG_DEFAULT, SIGDN,
        SIGDN_DESKTOPABSOLUTEPARSING, SIGDN_NORMALDISPLAY, SIIGBF_ICONONLY,
    },
};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, RECT},
    Graphics::{Dwm::*, Gdi::*},
    Networking::WinInet::InternetGetConnectedState,
    System::{Com::*, Power::*, Registry::*, SystemInformation::*},
    UI::{Shell::*, WindowsAndMessaging::*},
};

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

// Balance COM initialization even on short-lived worker threads. A thread
// already in the MTA keeps its existing apartment.
pub(crate) struct Apartment(bool);
impl Apartment {
    pub(crate) fn new() -> Self {
        Self(unsafe { CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32) } >= 0)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

// PIDLs, unlike COM interfaces, can be copied to another worker as plain data.
// The cache only contains complete, absolute ID lists returned by the shell.
static APPS: LazyLock<Mutex<HashMap<String, identity::App>>> = LazyLock::new(Mutex::default);

fn display_name(item: &IShellItem, kind: SIGDN) -> Option<String> {
    unsafe {
        let text = item.GetDisplayName(kind).ok()?;
        let value = text.to_string().ok();
        CoTaskMemFree(text.0.cast());
        value
    }
}

fn apps() -> Result<Value, String> {
    let _com = Apartment::new();
    let mut ids = HashMap::new();
    let mut items = Vec::new();
    // AppsFolder includes Store apps as well as traditional Start Menu links.
    unsafe {
        let folder: IShellItem = SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)
            .map_err(|e| format!("无法打开应用程序文件夹 · {e}"))?;
        let iter: IEnumShellItems = folder
            .BindToHandler(None, &BHID_EnumItems)
            .map_err(|e| format!("无法读取应用程序列表 · {e}"))?;
        loop {
            let mut slot = [None];
            iter.Next(&mut slot, None).map_err(|e| e.to_string())?;
            let Some(item) = slot[0].take() else { break };
            let Some(name) = display_name(&item, SIGDN_NORMALDISPLAY) else {
                continue;
            };
            if name.trim().is_empty() {
                continue;
            }
            let mut pidl = null_mut();
            if SHGetIDListFromObject(item.as_raw(), &mut pidl) < 0 || pidl.is_null() {
                continue;
            }
            let bytes =
                std::slice::from_raw_parts(pidl.cast::<u8>(), ILGetSize(pidl) as usize).to_vec();
            CoTaskMemFree(pidl.cast());
            if bytes.len() < 3 {
                continue;
            }
            let mut hash = DefaultHasher::new();
            let parsed = display_name(&item, SIGDN_DESKTOPABSOLUTEPARSING);
            if let Some(target) = &parsed {
                target.hash(&mut hash);
            } else {
                bytes.hash(&mut hash);
            }
            let id = format!("app-{:016x}", hash.finish());
            let app =
                identity::App::from_item(&item, name.clone(), parsed.unwrap_or_default(), bytes);
            let kind = app.kind;
            if ids.insert(id.clone(), app).is_none() {
                items.push(json!({"id": id, "name": name, "icon": "", "kind":kind}));
            }
        }
    }
    items.sort_by_cached_key(|v| v["name"].as_str().unwrap_or_default().to_lowercase());
    *APPS.lock().unwrap_or_else(|e| e.into_inner()) = ids;
    Ok(Value::Array(items))
}

fn app_id(id: &str) -> Option<Vec<u8>> {
    APPS.lock().ok()?.get(id).map(|a| a.pidl.clone())
}

// Keep full executable paths and shell PIDLs private to the application index.
pub(crate) fn tray_apps() -> Vec<(String, String, String)> {
    let catalog = APPS.lock().unwrap_or_else(|e| e.into_inner());
    catalog
        .iter()
        .filter(|(_, app)| app.kind == "app")
        .map(|(id, app)| {
            let file = std::path::Path::new(&app.target)
                .file_name()
                .and_then(|v| v.to_str())
                .unwrap_or_default();
            (id.clone(), app.name.clone(), file.to_string())
        })
        .collect()
}

fn execute(mut info: SHELLEXECUTEINFOW) -> Result<Value, String> {
    let _com = Apartment::new();
    info.cbSize = size_of::<SHELLEXECUTEINFOW>() as u32;
    // Wait for shell dispatch before releasing the arguments and apartment.
    info.fMask |= SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
    info.nShow = SW_SHOWNORMAL;
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        return Err(format!(
            "无法启动，请确认应用已安装 · {}",
            std::io::Error::last_os_error()
        ));
    }
    Ok(Value::Null)
}

fn launch(id: &str) -> Result<Value, String> {
    let mut pidl = app_id(id).ok_or("应用列表已变动，请重新打开启动台")?;
    execute(SHELLEXECUTEINFOW {
        fMask: SEE_MASK_INVOKEIDLIST,
        lpIDList: pidl.as_mut_ptr().cast(),
        ..Default::default()
    })
}

pub(crate) fn open_app_data(root: &std::path::Path) -> Result<Value, String> {
    use std::os::windows::ffi::OsStrExt;
    if !root.is_absolute() || !root.is_dir() {
        return Err("找不到应用资料文件夹".into());
    }
    let path: Vec<u16> = root.as_os_str().encode_wide().chain([0]).collect();
    execute(SHELLEXECUTEINFOW {
        lpVerb: windows_sys::w!("open"),
        lpFile: path.as_ptr(),
        ..Default::default()
    })
    .map_err(|_| "无法打开应用资料文件夹".into())
}

fn open(id: &str) -> Result<Value, String> {
    // Resolve executable names inside Windows, never via cwd or PATH.
    let (target, args) = match id {
        "calculator" => ("calc.exe", ""),
        "terminal" => return terminal::open(),
        "explorer" => ("explorer.exe", ""),
        "trash" => ("explorer.exe", "shell:RecycleBinFolder"),
        "messages" => (
            "explorer.exe",
            r"shell:AppsFolder\Microsoft.YourPhone_8wekyb3d8bbwe!App",
        ),
        "notes" => ("notepad.exe", ""),
        "paint" => ("mspaint.exe", ""),
        "taskmgr" => ("taskmgr.exe", ""),
        "store" => ("ms-windows-store:", ""),
        "mail" => ("mailto:", ""),
        "photos" => ("ms-photos:", ""),
        "music" => ("mswindowsmusic:", ""),
        "camera" => ("microsoft.windows.camera:", ""),
        "clock" => ("ms-clock:", ""),
        "maps" => ("bingmaps:", ""),
        "calendar" => ("outlookcal:", ""),
        "edge" => ("microsoft-edge:", ""),
        "settings" => ("ms-settings:", ""),
        "wifi" => ("ms-settings:network-wifi", ""),
        "bluetooth" => ("ms-settings:bluetooth", ""),
        "display" => ("ms-settings:display", ""),
        "sound" => ("ms-settings:sound", ""),
        "personalization" => ("ms-settings:personalization", ""),
        "network" => ("ms-settings:network-status", ""),
        "power" | "battery" => ("ms-settings:powersleep", ""),
        "time" => ("ms-settings:dateandtime", ""),
        "about" => ("ms-settings:about", ""),
        "windowsupdate" => ("ms-settings:windowsupdate", ""),
        "wallpaper" => ("ms-settings:personalization-background", ""),
        "theme" => ("ms-settings:themes", ""),
        "apps" => ("ms-settings:appsfeatures", ""),
        "notifications" => ("ms-settings:notifications", ""),
        "actioncenter" => ("ms-actioncenter:", ""),
        "mouse" => ("ms-settings:mousetouchpad", ""),
        "keyboard" => ("ms-settings:typing", ""),
        "accessibility" => ("ms-settings:easeofaccess-display", ""),
        "storage" => ("ms-settings:storagesense", ""),
        "taskbar" => ("ms-settings:taskbar", ""),
        "printers" => ("ms-settings:printers", ""),
        "fonts" => ("ms-settings:fonts", ""),
        "privacy" => ("ms-settings:privacy", ""),
        _ => return Err("未知的应用".into()),
    };
    let file = if target.ends_with(".exe") {
        let mut dir = [0; 512];
        let n = unsafe {
            if target == "explorer.exe" {
                GetWindowsDirectoryW(dir.as_mut_ptr(), dir.len() as u32)
            } else {
                GetSystemDirectoryW(dir.as_mut_ptr(), dir.len() as u32)
            }
        } as usize;
        if n == 0 || n >= dir.len() {
            return Err("无法读取 Windows 目录".into());
        }
        [dir[..n].to_vec(), wide(&format!(r"\{target}"))].concat()
    } else {
        wide(target)
    };
    let args = wide(args);
    execute(SHELLEXECUTEINFOW {
        lpFile: file.as_ptr(),
        lpParameters: if args.len() > 1 {
            args.as_ptr()
        } else {
            null()
        },
        ..Default::default()
    })
}

fn app_icons(data: &Value) -> Result<Value, String> {
    let _com = Apartment::new();
    let ids = data["ids"].as_array().ok_or("请指定应用")?;
    let mut icons = json!({});
    for id in ids.iter().take(48).filter_map(Value::as_str) {
        let Some(pidl) = app_id(id) else { continue };
        unsafe {
            if let Some(url) = large_app_icon(pidl.as_ptr().cast()) {
                icons[id] = Value::String(url);
                continue;
            }
            let mut info = SHFILEINFOW::default();
            if SHGetFileInfoW(
                pidl.as_ptr().cast(),
                0,
                &mut info,
                size_of::<SHFILEINFOW>() as u32,
                SHGFI_PIDL | SHGFI_ICON | SHGFI_LARGEICON,
            ) != 0
                && !info.hIcon.is_null()
            {
                icons[id] = Value::String(icon_url(info.hIcon));
                DestroyIcon(info.hIcon);
            }
        }
    }
    Ok(icons)
}

// Only called with an absolute AppsFolder PIDL collected by apps(). Request
// the Shell's icon, never a document thumbnail. Fall back to the original
// HICON path if an extension cannot supply a transparent 32-bit bitmap.
unsafe fn large_app_icon(
    pidl: *const windows::Win32::UI::Shell::Common::ITEMIDLIST,
) -> Option<String> {
    use windows::Win32::Foundation::SIZE;
    const SIDE: i32 = 96;
    let factory: IShellItemImageFactory = SHCreateItemFromIDList(pidl).ok()?;
    let bitmap = factory
        .GetImage(SIZE { cx: SIDE, cy: SIDE }, SIIGBF_ICONONLY)
        .ok()?
        .0;
    let dc = CreateCompatibleDC(null_mut());
    if dc.is_null() {
        DeleteObject(bitmap);
        return None;
    }
    let mut info = BITMAPINFO::default();
    info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
    info.bmiHeader.biWidth = SIDE;
    info.bmiHeader.biHeight = SIDE;
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    let mut pixels = vec![0u8; (SIDE * SIDE * 4) as usize];
    let lines = GetDIBits(
        dc,
        bitmap,
        0,
        SIDE as u32,
        pixels.as_mut_ptr().cast(),
        &mut info,
        DIB_RGB_COLORS,
    );
    DeleteDC(dc);
    DeleteObject(bitmap);
    (lines == SIDE && pixels.chunks_exact(4).any(|p| p[3] != 0))
        .then(|| encode_icon(SIDE as usize, &pixels))
}

// Rasterize an HICON into a transparent 32-bit ICO. Two backgrounds recover
// coverage even for classic icons with only a 1-bit AND mask.
fn icon_url(icon: HICON) -> String {
    const SIZE: usize = 32;
    const PIXELS: usize = SIZE * SIZE * 4;
    if icon.is_null() {
        return String::new();
    }
    let mut black = [0; PIXELS];
    let mut white = [0; PIXELS];
    unsafe {
        let dc = CreateCompatibleDC(null_mut());
        if dc.is_null() {
            return String::new();
        }
        let mut info = BITMAPINFO::default();
        info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        info.bmiHeader.biWidth = SIZE as i32;
        info.bmiHeader.biHeight = SIZE as i32;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        let mut data = null_mut();
        let bmp = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut data, null_mut(), 0);
        if bmp.is_null() {
            DeleteDC(dc);
            return String::new();
        }
        let old = SelectObject(dc, bmp);
        let mut success = true;
        for (shade, out) in [(0, &mut black), (255, &mut white)] {
            data.cast::<u8>().write_bytes(shade, PIXELS);
            success &= DrawIconEx(
                dc,
                0,
                0,
                icon,
                SIZE as i32,
                SIZE as i32,
                0,
                null_mut(),
                DI_NORMAL,
            ) != 0;
            GdiFlush();
            data.cast::<u8>()
                .copy_to_nonoverlapping(out.as_mut_ptr(), PIXELS);
        }
        SelectObject(dc, old);
        DeleteObject(bmp);
        DeleteDC(dc);
        if !success {
            return String::new();
        }
    }
    for i in (0..PIXELS).step_by(4) {
        let alpha = 255 - white[i].saturating_sub(black[i]);
        if alpha != 0 {
            for c in 0..3 {
                black[i + c] = ((black[i + c] as u16 * 255) / alpha as u16).min(255) as u8;
            }
        }
        black[i + 3] = alpha;
    }
    encode_icon(SIZE, &black)
}

// Both 32- and 96-pixel images have DWORD-aligned AND-mask rows.
fn encode_icon(size: usize, pixels: &[u8]) -> String {
    debug_assert!(matches!(size, 32 | 96) && pixels.len() == size * size * 4);
    let image_bytes = 40 + pixels.len() + size * size / 8;
    let mut ico = vec![0u8; 22 + image_bytes];
    ico[2] = 1; // ICONDIR, one image
    ico[4] = 1;
    ico[6] = size as u8;
    ico[7] = size as u8;
    ico[10] = 1;
    ico[12] = 32;
    ico[14..18].copy_from_slice(&(image_bytes as u32).to_le_bytes());
    ico[18] = 22;
    ico[22] = 40; // BITMAPINFOHEADER, height includes AND mask
    ico[26] = size as u8;
    ico[30] = (size * 2) as u8;
    ico[34] = 1;
    ico[36] = 32;
    ico[62..62 + pixels.len()].copy_from_slice(pixels);
    for (i, pixel) in pixels.chunks_exact(4).enumerate() {
        if pixel[3] == 0 {
            ico[62 + pixels.len() + i / 8] |= 0x80 >> (i % 8);
        }
    }
    format!("data:image/x-icon;base64,{}", BASE64_STANDARD.encode(ico))
}

pub(crate) fn build_number() -> u32 {
    static BUILD: OnceLock<u32> = OnceLock::new();
    *BUILD.get_or_init(|| {
        let mut buf = [0u16; 32];
        let mut len = size_of::<[u16; 32]>() as u32;
        let status = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                wide(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion").as_ptr(),
                wide("CurrentBuildNumber").as_ptr(),
                RRF_RT_REG_SZ,
                null_mut(),
                buf.as_mut_ptr().cast(),
                &mut len,
            )
        };
        if status != 0 {
            return 0;
        }
        String::from_utf16_lossy(&buf)
            .trim_end_matches('\0')
            .parse()
            .unwrap_or(0)
    })
}

fn status() -> Value {
    let mut power = SYSTEM_POWER_STATUS::default();
    let available = unsafe { GetSystemPowerStatus(&mut power) } != 0
        && power.BatteryFlag & 128 == 0
        && power.BatteryLifePercent <= 100;
    let mut network = 0;
    let online = unsafe { InternetGetConnectedState(&mut network, 0) } != 0;
    let build = build_number();
    json!({
        "battery": available.then_some(power.BatteryLifePercent),
        "charging": available && power.BatteryFlag & 8 != 0,
        "ac": power.ACLineStatus == 1,
        "online": online,
        "user": std::env::var("USERNAME").unwrap_or_else(|_| "用户".into()),
        "os": if build >= 22000 { "Windows 11" } else if build > 0 { "Windows 10" } else { "Windows" },
        "build": build,
    })
}

#[derive(Clone, Copy, Hash, Eq, PartialEq)]
pub(crate) struct WindowKey {
    pub hwnd: usize,
    pub pid: u32,
}

impl WindowKey {
    pub fn id(self) -> String {
        format!("win-{}-{:x}", self.pid, self.hwnd)
    }

    pub fn valid(self) -> bool {
        let mut owner = 0;
        unsafe { GetWindowThreadProcessId(self.hwnd as HWND, &mut owner) };
        owner != 0 && owner == self.pid
    }
}

fn attribute(hwnd: HWND, attr: i32) -> Option<u32> {
    let mut value = 0u32;
    let hr =
        unsafe { DwmGetWindowAttribute(hwnd, attr as u32, (&mut value as *mut u32).cast(), 4) };
    (hr >= 0).then_some(value)
}

fn set_attribute(hwnd: HWND, attr: i32, value: u32) -> bool {
    unsafe { DwmSetWindowAttribute(hwnd, attr as u32, (&value as *const u32).cast(), 4) >= 0 }
}

fn visible_windows() -> Vec<(WindowKey, String)> {
    unsafe extern "system" fn collect(hwnd: HWND, param: LPARAM) -> i32 {
        let mut pid = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0
            || pid == std::process::id()
            || IsWindowVisible(hwnd) == 0
            || hwnd == GetShellWindow()
        {
            return 1;
        }
        let ext = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if ext & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) != 0
            || (ext & WS_EX_APPWINDOW == 0 && !GetWindow(hwnd, GW_OWNER).is_null())
            || attribute(hwnd, DWMWA_CLOAKED).unwrap_or_default() != 0
        {
            return 1;
        }
        let mut title = [0; 512];
        let n = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
        if n > 0 || ext & WS_EX_APPWINDOW != 0 {
            let name = String::from_utf16_lossy(&title[..n as usize]);
            let windows = &mut *(param as *mut Vec<(WindowKey, String)>);
            windows.push((
                WindowKey {
                    hwnd: hwnd as usize,
                    pid,
                },
                name,
            ));
        }
        1
    }
    let mut result = Vec::new();
    // EnumWindows calls collect synchronously on this thread.
    unsafe {
        EnumWindows(
            Some(collect),
            (&mut result as *mut Vec<(WindowKey, String)>) as LPARAM,
        )
    };
    result
}

fn window_icon(hwnd: HWND) -> String {
    unsafe {
        let mut handle = 0;
        SendMessageTimeoutW(
            hwnd,
            WM_GETICON,
            ICON_BIG as usize,
            0,
            SMTO_ABORTIFHUNG | SMTO_BLOCK,
            30,
            &mut handle,
        );
        if handle == 0 {
            #[cfg(target_pointer_width = "64")]
            {
                handle = GetClassLongPtrW(hwnd, GCLP_HICON);
            }
            #[cfg(target_pointer_width = "32")]
            {
                handle = GetClassLongW(hwnd, GCL_HICON) as usize;
            }
        }
        // The icon is borrowed from the other application.
        icon_url(handle as HICON)
    }
}

pub(crate) fn app_window(id: &str) -> Option<WindowKey> {
    visible_windows()
        .into_iter()
        .map(|(key, _)| key)
        .find(|key| key.id() == id && key.valid())
}

// A tray click may race the WebView's periodic Dock snapshot. Match a fresh
// HWND by application identity, never by window titles or notification text.
pub(crate) fn tray_window(app: &str, preferred: Option<&str>) -> Option<WindowKey> {
    let mut windows = visible_windows();
    if let Some(id) = preferred {
        if let Some(index) = windows.iter().position(|(key, _)| key.id() == id) {
            windows.swap(0, index);
        }
    }
    windows
        .into_iter()
        .map(|(key, _)| key)
        .find(|&key| identity::identify(key).app_id.as_deref() == Some(app) && key.valid())
}

// A Dock press must use live foreground ownership. The task list can be up
// to one poll old, especially when quickly minimizing and restoring a window.
pub(crate) fn foreground_id() -> String {
    unsafe {
        let front = GetForegroundWindow();
        let owner = GetAncestor(front, GA_ROOTOWNER);
        let hwnd = if owner.is_null() { front } else { owner };
        let mut pid = 0;
        if hwnd.is_null() || GetWindowThreadProcessId(hwnd, &mut pid) == 0 || IsIconic(hwnd) != 0 {
            return String::new();
        }
        if pid == std::process::id() {
            return "desktop".to_string();
        }
        WindowKey {
            hwnd: hwnd as usize,
            pid,
        }
        .id()
    }
}

fn focus(id: &str, action: &str) -> Result<Value, String> {
    let key = app_window(id).ok_or("窗口已关闭")?;
    let hwnd = key.hwnd as HWND;
    unsafe {
        if action == "restoreWindow" {
            if IsIconic(hwnd) != 0 && ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE) == 0 {
                return Err("无法还原该窗口".into());
            }
            return Ok(Value::Null);
        }
        if action == "minimizeWindow" || (action == "toggleWindow" && foreground_id() == id) {
            if IsIconic(hwnd) != 0 {
                return Ok(Value::Bool(false));
            }
            if ShowWindowAsync(hwnd, SW_MINIMIZE) == 0 {
                return Err("无法最小化该窗口".into());
            }
            return Ok(Value::Null);
        }
        if IsIconic(hwnd) != 0 {
            ShowWindowAsync(hwnd, SW_RESTORE);
        }
        if SetForegroundWindow(hwnd) == 0 && GetForegroundWindow() != hwnd {
            return Err("Windows 未允许切换到该窗口".into());
        }
    }
    Ok(Value::Null)
}

// Only write DWM attributes that we can also read back. No process hooks,
// style-bit changes, owner changes, registry writes or non-client overlays.
#[derive(Default)]
struct Decorations {
    dark: Option<bool>,
    saved: HashMap<WindowKey, Vec<(i32, u32, u32)>>,
}

impl Decorations {
    fn restore(&mut self) {
        self.dark = None;
        for (key, attributes) in self.saved.drain() {
            if !key.valid() {
                continue;
            }
            let hwnd = key.hwnd as HWND;
            for (attr, original, applied) in attributes {
                // Respect any subsequent change made by the application itself.
                if attribute(hwnd, attr) == Some(applied) {
                    set_attribute(hwnd, attr, original);
                }
            }
        }
    }

    fn update(&mut self, windows: &[(WindowKey, String)]) {
        let Some(dark) = self.dark else { return };
        self.saved.retain(|key, _| key.valid());
        for (key, _) in windows {
            let hwnd = key.hwnd as HWND;
            if self.saved.contains_key(key)
                || !key.valid()
                || unsafe { GetWindowLongW(hwnd, GWL_STYLE) as u32 } & WS_CAPTION != WS_CAPTION
            {
                continue;
            }
            let mut attributes = Vec::new();
            for (attr, value) in [
                (DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND as u32),
                (
                    DWMWA_CAPTION_COLOR,
                    if dark { 0x00363332 } else { 0x00f6f4f4 },
                ),
                (DWMWA_TEXT_COLOR, if dark { 0x00f7f7f7 } else { 0x00232323 }),
            ] {
                if let Some(original) = attribute(hwnd, attr) {
                    if original != value && set_attribute(hwnd, attr, value) {
                        attributes.push((attr, original, value));
                    }
                }
            }
            self.saved.insert(*key, attributes);
        }
    }
}

static DECORATIONS: LazyLock<Mutex<Decorations>> = LazyLock::new(Mutex::default);

pub fn restore_windows() {
    DECORATIONS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .restore();
}

fn style_windows(mode: &str) -> Result<Value, String> {
    let dark = match mode {
        "off" => {
            restore_windows();
            return Ok(Value::Null);
        }
        "dark" => true,
        "light" => false,
        _ => return Err("未知的标题栏模式".into()),
    };
    if build_number() < 22000 {
        return Err("原生标题栏配色和圆角需要 Windows 11".into());
    }
    let windows = visible_windows();
    let mut style = DECORATIONS.lock().unwrap_or_else(|e| e.into_inner());
    if style.dark != Some(dark) {
        style.restore();
        style.dark = Some(dark);
    }
    style.update(&windows);
    Ok(Value::Null)
}

fn screen_state(hwnd: HWND, minimized: bool) -> (bool, bool) {
    unsafe {
        let screen = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(screen, &mut info) == 0 {
            return (false, false);
        }
        let primary = info.dwFlags & MONITORINFOF_PRIMARY != 0;
        if minimized
            || (IsZoomed(hwnd) != 0
                && GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_CAPTION == WS_CAPTION)
        {
            return (primary, false);
        }
        let mut rect = RECT::default();
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            (&mut rect as *mut RECT).cast(),
            size_of::<RECT>() as u32,
        ) < 0
            && GetWindowRect(hwnd, &mut rect) == 0
        {
            return (primary, false);
        }
        let area = info.rcMonitor;
        let covers = rect.left <= area.left
            && rect.top <= area.top
            && rect.right >= area.right
            && rect.bottom >= area.bottom;
        (primary, covers)
    }
}

fn windows() -> Value {
    let windows = visible_windows();
    crate::nativefx::remember(windows.iter().map(|(key, _)| *key));
    DECORATIONS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .update(&windows);
    // Only send WM_GETICON when a window first appears. A hung window must
    // not repeatedly stall Dock polling.
    static ICONS: LazyLock<Mutex<HashMap<WindowKey, String>>> = LazyLock::new(Mutex::default);
    let mut icons = ICONS.lock().unwrap_or_else(|e| e.into_inner());
    icons.retain(|key, _| windows.iter().any(|(k, _)| k == key));
    let foreground = unsafe { GetForegroundWindow() };
    let owner = unsafe { GetAncestor(foreground, GA_ROOTOWNER) };
    Value::Array(windows.into_iter().map(|(key, mut name)| {
        let hwnd = key.hwnd as HWND;
        let identity=identity::identify(key);
        if name.is_empty(){name=identity.name.clone();}
        let minimized=unsafe { IsIconic(hwnd) != 0 };
        let (primary,fullscreen)=screen_state(hwnd,minimized);
        let icon=icons.entry(key).or_insert_with(||window_icon(hwnd));
        json!({"id": key.id(), "name": name, "icon": icon,
            "appId": identity.app_id, "group": identity.group, "appName": if identity.name.is_empty(){&name}else{&identity.name},
            "minimized": minimized, "primary":primary, "focus":hwnd==foreground||hwnd==owner,"isFullscreen":fullscreen})
    }).collect())
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    let id = data["id"].as_str().unwrap_or_default();
    match action {
        "apps" => apps(),
        "appIcons" => app_icons(data),
        "launch" => launch(id),
        "open" => open(id),
        "status" => Ok(status()),
        "windows" => Ok(windows()),
        "focus" | "toggleWindow" | "minimizeWindow" | "restoreWindow" => focus(id, action),
        "styleWindows" => style_windows(data["mode"].as_str().unwrap_or_default()),
        _ => Err("不支持的系统操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn icon_header_and_transparency_at_both_sizes() {
        for side in [32, 96] {
            let mut pixels = vec![0u8; side * side * 4];
            pixels[..4].copy_from_slice(&[30, 70, 120, 171]);
            let url = encode_icon(side, &pixels);
            let bytes = BASE64_STANDARD
                .decode(url.split_once(',').unwrap().1)
                .unwrap();
            assert_eq!(bytes[6] as usize, side);
            assert_eq!(bytes[7] as usize, side);
            assert_eq!(bytes[30] as usize, side * 2);
            assert_eq!(bytes.len(), 62 + pixels.len() + side * side / 8);
            assert_eq!(bytes[62..66], pixels[..4]);
            assert_eq!(bytes[62 + pixels.len()], 0b0111_1111);
        }
    }

    #[test]
    fn reject_arbitrary_targets() {
        let args = json!({"id": "C:\\example.exe"});
        assert!(handle("open", &args).is_err());
        assert!(handle("launch", &args).is_err());
        assert!(handle("focus", &args).is_err());
        assert!(handle("toggleWindow", &args).is_err());
        assert!(handle("styleWindows", &json!({"mode": "bad"})).is_err());
    }

    #[test]
    fn status_shape() {
        let s = status();
        assert!(s["online"].is_boolean());
        assert!(s["build"].is_number());
        assert!(s["battery"].is_null() || s["battery"].as_u64().unwrap() <= 100);
    }
}
