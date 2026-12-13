//! User-invoked helpers. No background screen capture, device settings writes
//! or free-form process launching. Migrations use a native picker on this side
//! of the IPC boundary, retaining only an expiring selection in memory.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::OsString,
    fs::{self, File},
    io::{self, Write},
    os::windows::{
        ffi::{OsStrExt, OsStringExt},
        fs::MetadataExt,
    },
    path::{Component, Path, PathBuf, Prefix},
    ptr::{null, null_mut},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use windows::{
    core::w,
    Win32::{
        Foundation::HWND,
        System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
        UI::Shell::*,
    },
};
use windows_sys::Win32::{
    Foundation::{LPARAM, POINT},
    Graphics::Gdi::*,
    NetworkManagement::NetManagement::*,
    Storage::FileSystem::{CopyFileW, GetDriveTypeW},
    System::{Com::CoTaskMemFree, SystemInformation::*, WindowsProgramming::GetUserNameW},
    UI::{
        Shell::ShellExecuteW,
        WindowsAndMessaging::{
            GetForegroundWindow, GetPhysicalCursorPos, GetWindowThreadProcessId, SW_SHOWNORMAL,
        },
    },
};
type Reply = Result<Value, String>;

fn text(s: &[u16]) -> String {
    String::from_utf16_lossy(s.split(|c| *c == 0).next().unwrap_or_default())
}
fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}
fn confirmed(data: &Value) -> Result<(), String> {
    if data["confirmed"] == true {
        Ok(())
    } else {
        Err("请先确认此操作".into())
    }
}

fn open_tool(data: &Value) -> Reply {
    confirmed(data)?;
    let tool = match data["target"].as_str() {
        Some("snip") => "ms-screenclip:",
        Some("snippingTool") => "SnippingTool.exe",
        Some("magnify") => "Magnify.exe",
        Some("magnifierSettings") => "ms-settings:easeofaccess-magnifier",
        Some("narrate") => "Narrator.exe",
        Some("narratorSettings") => "ms-settings:easeofaccess-narrator",
        Some("fonts") => "ms-settings:fonts",
        Some("wifi") => "ms-settings:network-wifi",
        _ => return Err("未知系统工具".into()),
    };
    let path = if tool.ends_with(".exe") {
        let mut dir = [0u16; 512];
        let n = unsafe { GetSystemDirectoryW(dir.as_mut_ptr(), dir.len() as u32) } as usize;
        if n == 0 || n >= dir.len() {
            return Err("无法定位 Windows 系统目录".into());
        }
        PathBuf::from(OsString::from_wide(&dir[..n])).join(tool)
    } else {
        PathBuf::from(tool)
    };
    let _apt = crate::system::Apartment::new();
    if unsafe {
        ShellExecuteW(
            null_mut(),
            windows_sys::w!("open"),
            wide(&path).as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    } as isize
        <= 32
    {
        return Err("Windows 未能打开此工具。请检查系统组件是否可用。".into());
    }
    Ok(Value::Null)
}

fn pixel(data: &Value) -> Reply {
    confirmed(data)?;
    let mut point = POINT::default();
    let value = unsafe {
        if GetPhysicalCursorPos(&mut point) == 0 {
            return Err("未能定位指针".into());
        }
        let dc = GetDC(null_mut());
        if dc.is_null() {
            return Err("无法访问屏幕".into());
        }
        let color = GetPixel(dc, point.x, point.y);
        ReleaseDC(null_mut(), dc);
        color
    };
    if value == CLR_INVALID {
        return Err("此位置无法取色".into());
    }
    Ok(json!([
        value & 255,
        (value >> 8) & 255,
        (value >> 16) & 255
    ]))
}

// Directory Utility reads local membership metadata, not domain users, tokens,
// group memberships, saved passwords or remote directory contents.
fn computer(kind: COMPUTER_NAME_FORMAT) -> Option<String> {
    let mut s = [0u16; 512];
    let mut len = s.len() as u32;
    (unsafe { GetComputerNameExW(kind, s.as_mut_ptr(), &mut len) } != 0 && len > 0)
        .then(|| text(&s))
}
fn directory() -> Value {
    let mut name = [0u16; 512];
    let mut len = name.len() as u32;
    let user = (unsafe { GetUserNameW(name.as_mut_ptr(), &mut len) } != 0).then(|| text(&name));
    let mut joined = null_mut();
    let mut state = 0;
    let ok = unsafe { NetGetJoinInformation(null(), &mut joined, &mut state) } == 0;
    let group = if ok && !joined.is_null() {
        let mut len = 0;
        unsafe {
            while len < 1024 && *joined.add(len) != 0 {
                len += 1;
            }
            let value = text(std::slice::from_raw_parts(joined, len));
            NetApiBufferFree(joined.cast());
            Some(value)
        }
    } else {
        None
    };
    let status = if !ok {
        None
    } else if state == NetSetupDomainName {
        Some("域")
    } else if state == NetSetupWorkgroupName {
        Some("工作组")
    } else if state == NetSetupUnjoined {
        Some("未加入")
    } else {
        None
    };
    json!({"computer":computer(ComputerNameNetBIOS),"host":computer(ComputerNameDnsHostname),
        "domain":computer(ComputerNameDnsDomain),"user":user,"membership":status,"group":group})
}

#[derive(Default)]
struct Font {
    kind: u32,
    scripts: BTreeSet<String>,
    styles: BTreeSet<(String, i32, bool)>,
}
fn fonts(filter: Option<&str>) -> Reply {
    unsafe extern "system" fn collect(
        record: *const LOGFONTW,
        _: *const TEXTMETRICW,
        kind: u32,
        data: LPARAM,
    ) -> i32 {
        let ex = &*record.cast::<ENUMLOGFONTEXW>();
        let font = &ex.elfLogFont;
        let name = text(&font.lfFaceName);
        if name.starts_with('@') || name.is_empty() {
            return 1;
        }
        let map = &mut *(data as *mut BTreeMap<String, Font>);
        let row = map.entry(name).or_default();
        row.kind |= kind;
        let script = text(&ex.elfScript);
        if !script.is_empty() {
            row.scripts.insert(script);
        }
        row.styles
            .insert((text(&ex.elfStyle), font.lfWeight, font.lfItalic != 0));
        1
    }
    let mut map: BTreeMap<String, Font> = BTreeMap::new();
    let mut query = LOGFONTW {
        lfCharSet: DEFAULT_CHARSET,
        ..Default::default()
    };
    if let Some(name) = filter {
        let units: Vec<_> = name.encode_utf16().collect();
        if units.is_empty() || units.len() >= query.lfFaceName.len() || units.contains(&0) {
            return Err("无效的字体名称".into());
        }
        query.lfFaceName[..units.len()].copy_from_slice(&units);
    }
    unsafe {
        let dc = CreateCompatibleDC(null_mut());
        if dc.is_null() {
            return Err("无法枚举系统字体".into());
        }
        EnumFontFamiliesExW(
            dc,
            &query,
            Some(collect),
            (&mut map as *mut BTreeMap<String, Font>) as isize,
            0,
        );
        DeleteDC(dc);
    }
    if let Some(name) = filter {
        let row = map.get(name).ok_or("此字体已不可用，请刷新。")?;
        return Ok(json!(row
            .styles
            .iter()
            .map(|(name, weight, italic)| json!({
                "name":name,"weight":weight,"italic":italic
            }))
            .collect::<Vec<_>>()));
    }
    let items = map
        .into_iter()
        .map(|(name, row)| {
            let kind = if row.kind & TRUETYPE_FONTTYPE != 0 {
                "轮廓字体"
            } else if row.kind & RASTER_FONTTYPE != 0 {
                "位图字体"
            } else {
                "设备字体"
            };
            json!({"name":name,"kind":kind,"scripts":row.scripts})
        })
        .collect::<Vec<_>>();
    Ok(json!(items))
}

fn destination(key: &str) -> bool {
    matches!(
        key,
        "documents" | "pictures" | "music" | "videos" | "downloads" | "desktop"
    )
}
fn no_links(path: &Path) -> Result<(), String> {
    let mut components = path.components();
    if !matches!(components.next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)))
        || components.next() != Some(Component::RootDir)
        || !components.all(|c| matches!(c, Component::Normal(_)))
    {
        return Err("请选择本地磁盘上的文件".into());
    }
    let mut parents: Vec<_> = path.ancestors().collect();
    let root = parents.pop().ok_or("路径无效")?;
    if !matches!(unsafe { GetDriveTypeW(wide(root).as_ptr()) }, 2 | 3 | 5 | 6) {
        return Err("不支持此磁盘".into());
    }
    for p in parents.into_iter().rev() {
        let meta = fs::symlink_metadata(p).map_err(|_| "文件已失效或无法访问")?;
        if meta.is_symlink() || fs::read_link(p).is_ok() {
            return Err("不能通过链接或目录联接复制文件".into());
        }
    }
    Ok(())
}

fn unique<T>(
    folder: &Path,
    name: &str,
    mut create: impl FnMut(&Path) -> io::Result<T>,
) -> Result<(PathBuf, T), String> {
    if !crate::finder::valid_name(name) || name.eq_ignore_ascii_case("desktop.ini") {
        return Err("不支持此文件名".into());
    }
    let ext = Path::new(name)
        .extension()
        .and_then(|s| s.to_str())
        .map_or(0, |s| s.len() + 1);
    let (base, ext) = name.split_at(name.len() - ext);
    for n in 0..10_000 {
        let new_name = if n == 0 {
            name.to_string()
        } else {
            let suffix = format!(" ({n}){ext}");
            let mut used = suffix.encode_utf16().count();
            let stem: String = base
                .chars()
                .take_while(|ch| {
                    used += ch.len_utf16();
                    used <= 255
                })
                .collect();
            if stem.is_empty() {
                return Err("文件名太长，无法创建副本".into());
            }
            stem + &suffix
        };
        let path = folder.join(new_name);
        match create(&path) {
            Ok(v) => return Ok((path, v)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("同名文件过多".into())
}

struct Source {
    path: PathBuf,
    name: String,
    size: u64,
    modified: u64,
}
impl Source {
    fn inspect(path: PathBuf) -> Result<Self, String> {
        no_links(&path)?;
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|s| crate::finder::valid_name(s))
            .ok_or("无效文件名")?
            .to_owned();
        let data = fs::symlink_metadata(&path).map_err(|_| "无法读取选中文件")?;
        if !data.is_file() {
            return Err("请选择普通文件。".into());
        }
        Ok(Self {
            path,
            name,
            size: data.file_size(),
            modified: data.last_write_time(),
        })
    }
    fn copy(&self, dir: &Path) -> Result<PathBuf, String> {
        let now = Self::inspect(self.path.clone())?;
        if now.size != self.size || now.modified != self.modified {
            return Err("文件已变化，请重新选择。".into());
        }
        let from = wide(&self.path);
        let (target, ()) = unique(dir, &self.name, |to| {
            if unsafe { CopyFileW(from.as_ptr(), wide(to).as_ptr(), 1) } != 0 {
                Ok(())
            } else {
                Err(io::Error::last_os_error())
            }
        })?;
        Ok(target)
    }
}
struct Selection {
    id: u64,
    created: Instant,
    files: Vec<Source>,
}
static PENDING: Mutex<Option<Selection>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);

fn choose_files() -> windows::core::Result<Vec<PathBuf>> {
    unsafe {
        let dlg: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        dlg.SetOptions(
            dlg.GetOptions()?
                | FOS_NOCHANGEDIR
                | FOS_FILEMUSTEXIST
                | FOS_PATHMUSTEXIST
                | FOS_FORCEFILESYSTEM
                | FOS_DONTADDTORECENT
                | FOS_NODEREFERENCELINKS
                | FOS_ALLOWMULTISELECT,
        )?;
        dlg.SetTitle(w!("选择要复制到独立资料库的文件"))?;
        let owner = GetForegroundWindow();
        let mut pid = 0;
        GetWindowThreadProcessId(owner, &mut pid);
        if let Err(e) = dlg.Show((pid == std::process::id()).then_some(HWND(owner))) {
            if e.code().0 as u32 == 0x800704c7 {
                return Ok(Vec::new());
            }
            return Err(e);
        }
        let list = dlg.GetResults()?;
        let mut paths = Vec::new();
        for i in 0..list.GetCount()?.min(1025) {
            let path = list.GetItemAt(i)?.GetDisplayName(SIGDN_FILESYSPATH)?;
            paths.push(PathBuf::from(OsString::from_wide(path.as_wide())));
            CoTaskMemFree(path.0.cast());
        }
        Ok(paths)
    }
}

fn choose(data: &Value) -> Reply {
    confirmed(data)?;
    let _apt = crate::system::Apartment::new();
    let paths = choose_files().map_err(|_| "无法打开文件选择对话框")?;
    if paths.is_empty() {
        return Ok(Value::Null);
    }
    if paths.len() > 1024 {
        return Err("每次最多选择 1,024 个文件。".into());
    }
    let files = paths
        .into_iter()
        .map(Source::inspect)
        .collect::<Result<Vec<_>, _>>()?;
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let info = files
        .iter()
        .map(|f| json!({"name":f.name,"size":f.size}))
        .collect::<Vec<_>>();
    *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = Some(Selection {
        id,
        created: Instant::now(),
        files,
    });
    Ok(json!({"id":id,"files":info}))
}
fn take_selection(data: &Value) -> Option<Selection> {
    let mut lock = PENDING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(id) = data["id"].as_u64() {
        if lock.as_ref().is_some_and(|s| s.id == id) {
            return lock.take();
        }
    }
    None
}

fn migrate(data: &Value) -> Reply {
    confirmed(data)?;
    let key = data["target"]
        .as_str()
        .filter(|s| destination(s))
        .ok_or("请选择独立资料库目录")?;
    let selected = take_selection(data)
        .filter(|s| s.created.elapsed() < Duration::from_secs(1800))
        .ok_or("所选项目已失效，请重新选择。")?;
    let folder = crate::finder::library_dir(key)?;
    no_links(&folder)?;
    let mut errors = Vec::new();
    let mut copied = Vec::new();
    for file in selected.files {
        match file.copy(&folder) {
            Ok(path) => copied.push(
                path.file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string(),
            ),
            Err(e) => errors.push(format!("{}，{e}", file.name)),
        }
    }
    Ok(
        json!({"names":copied,"failed":errors.len(),"errors":errors.into_iter().take(12).collect::<Vec<_>>()}),
    )
}

const MAX_PNG: usize = 32 * 1024 * 1024;
// This is an IPC envelope check for PNGs encoded by the local canvas. Never
// decompress arbitrary image data in the host or accept an output path.
fn is_png(data: &[u8]) -> bool {
    if data.len() < 58
        || data.len() > MAX_PNG
        || !data.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        || !data.ends_with(b"\0\0\0\0IEND\xaeB\x60\x82")
    {
        return false;
    }
    let read = |i| u32::from_be_bytes(data[i..i + 4].try_into().unwrap());
    let (width, height) = (read(16), read(20));
    if !(1..=32768).contains(&width)
        || !(1..=32768).contains(&height)
        || width * height > 40_000_000
    {
        return false;
    }
    let end = data.len() - 12;
    let mut at = 33;
    let mut image_data = false;
    while at + 12 <= end {
        let length = read(at) as usize;
        if length > end - at - 12 {
            return false;
        }
        match &data[at + 4..at + 8] {
            b"IHDR" | b"IEND" => return false,
            b"IDAT" if length > 0 => image_data = true,
            _ => {}
        }
        at += 12 + length;
    }
    image_data && at == end
}
fn save_capture(data: &Value) -> Reply {
    confirmed(data)?;
    let encoded = data["bytes"]
        .as_str()
        .filter(|s| s.len() <= MAX_PNG.div_ceil(3) * 4)
        .ok_or("图片超过 32 MB")?;
    let image = STANDARD.decode(encoded).map_err(|_| "图片数据无效")?;
    if !is_png(&image) {
        return Err("请选择有效的 PNG 图片".into());
    }
    let dir = crate::finder::library_dir("pictures")?;
    no_links(&dir)?;
    let mut t = windows_sys::Win32::Foundation::SYSTEMTIME::default();
    unsafe {
        GetLocalTime(&mut t);
    }
    let name = format!(
        "截屏 {:04}-{:02}-{:02} {:02}.{:02}.{:02}.png",
        t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond
    );
    let (target, mut output) = unique(&dir, &name, |p| File::create_new(p))?;
    output
        .write_all(&image)
        .and_then(|_| output.sync_all())
        .map_err(|e| format!("未能写完文件，{e}"))?;
    Ok(json!({"name":target.file_name().and_then(|n|n.to_str())}))
}

pub fn handle(action: &str, data: &Value) -> Reply {
    match action {
        "assist.open" => open_tool(data),
        "assist.pixel" => pixel(data),
        "assist.save" => save_capture(data),
        "assist.directory" => Ok(directory()),
        "assist.fonts" => fonts(None),
        "assist.styles" => fonts(Some(data["name"].as_str().ok_or("未选择字体")?)),
        "assist.choose" => choose(data),
        "assist.migrate" => migrate(data),
        "assist.clear" => {
            drop(take_selection(data));
            Ok(Value::Null)
        }
        _ => Err("未知辅助工具操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn privileged_actions_reject_missing_consent() {
        for action in [
            "assist.open",
            "assist.save",
            "assist.pixel",
            "assist.choose",
            "assist.migrate",
        ] {
            assert!(handle(action, &json!({})).is_err());
        }
        assert!(open_tool(&json!({"target":"unknown","confirmed":true})).is_err());
        assert!(migrate(&json!({"confirmed":true,"target":"../file"})).is_err());
    }
    #[test]
    fn safe_name_collisions_use_numbered_candidates() {
        let mut seen = Vec::new();
        let (file, ()) = unique(Path::new("mock"), "image.png", |p| {
            seen.push(p.to_owned());
            if seen.len() < 3 {
                Err(io::ErrorKind::AlreadyExists.into())
            } else {
                Ok(())
            }
        })
        .unwrap();
        assert_eq!(file, Path::new("mock").join("image (2).png"));
        for bad in ["..", "CON.dat", "a:b.jpg", "Desktop.ini", "abc/run"] {
            assert!(unique(Path::new("mock"), bad, |_| Ok(())).is_err());
        }
    }
    #[test]
    fn reject_invalid_image_payloads() {
        let mut bytes = [0u8; 45];
        bytes[..16].copy_from_slice(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR");
        bytes[33..].copy_from_slice(b"\0\0\0\0IEND\xaeB\x60\x82");
        assert!(!is_png(&bytes));
        bytes[19] = 10;
        bytes[23] = 15;
        assert!(!is_png(&bytes));
        assert!(!is_png(&bytes[..43]));
        let mut valid = STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=").unwrap();
        assert!(is_png(&valid));
        valid[33..37].fill(0xff);
        assert!(!is_png(&valid));
    }
    #[test]
    fn no_external_targets_or_forged_selections() {
        for key in ["win.documents", "C:\\", "home", "../pictures"] {
            assert!(!destination(key));
        }
        assert!(migrate(&json!({"confirmed":true, "target":"documents",
            "id":0, "files":[{"path":"ignored.txt"}]}))
        .is_err());
        assert!(open_tool(&json!({"confirmed":true,"target":"cmd.exe"})).is_err());
    }
}
