//! Local filesystem operations for the trusted desktop webview.

mod clipboard;
mod edit;
pub(crate) mod preview;

use serde_json::{json, Value};
use std::{
    ffi::OsString,
    fs, io,
    os::windows::{ffi::OsStringExt, fs::MetadataExt},
    path::{Component, Path, PathBuf, Prefix},
    ptr::{null, null_mut},
    sync::Mutex,
    time::{Duration, Instant, UNIX_EPOCH},
};
use windows_sys::{
    core::{w, GUID},
    Win32::{
        Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
        Storage::FileSystem::{
            BusType1394, BusTypeSd, BusTypeUsb, CreateFileW, GetDiskFreeSpaceExW, GetDriveTypeW,
            GetLogicalDrives, GetVolumeInformationW, QueryDosDeviceW, FILE_ATTRIBUTE_DIRECTORY,
            FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM, FILE_SHARE_DELETE, FILE_SHARE_READ,
            FILE_SHARE_WRITE, OPEN_EXISTING,
        },
        System::{
            Com::CoTaskMemFree,
            Diagnostics::Debug::{GetThreadErrorMode, SetThreadErrorMode, SEM_FAILCRITICALERRORS},
            Ioctl::{
                PropertyStandardQuery, StorageDeviceProperty, IOCTL_STORAGE_QUERY_PROPERTY,
                STORAGE_DEVICE_DESCRIPTOR, STORAGE_PROPERTY_QUERY,
            },
            IO::DeviceIoControl,
        },
        UI::{Shell::*, WindowsAndMessaging::SW_SHOWNORMAL},
    },
};

const WINDOWS: &[(&str, GUID)] = &[
    ("windows", FOLDERID_Profile),
    ("win.desktop", FOLDERID_Desktop),
    ("win.documents", FOLDERID_Documents),
    ("win.downloads", FOLDERID_Downloads),
    ("win.pictures", FOLDERID_Pictures),
    ("win.music", FOLDERID_Music),
    ("win.videos", FOLDERID_Videos),
];

const LIBRARY: &[(&str, &str)] = &[
    ("desktop", "Desktop"),
    ("documents", "Documents"),
    ("downloads", "Downloads"),
    ("music", "Music"),
    ("pictures", "Pictures"),
    ("videos", "Movies"),
];

fn known_folder(id: &GUID) -> Option<PathBuf> {
    let mut buf = null_mut();
    // The shell allocates a NUL-terminated UTF-16 string with the COM allocator.
    unsafe {
        let hr = SHGetKnownFolderPath(id, KF_FLAG_DONT_VERIFY as u32, null_mut(), &mut buf);
        if buf.is_null() {
            return None;
        }
        let path = (hr >= 0).then(|| {
            let mut n = 0;
            while *buf.add(n) != 0 {
                n += 1;
            }
            PathBuf::from(OsString::from_wide(std::slice::from_raw_parts(buf, n)))
        });
        CoTaskMemFree(buf.cast());
        path
    }
}

fn library_child(key: &str) -> Result<&'static str, String> {
    match key {
        "home" => Ok(""),
        "movies" => Ok("Movies"),
        _ => LIBRARY
            .iter()
            .find_map(|&(id, name)| (id == key).then_some(name))
            .ok_or_else(|| "未知的 nearlyMac 文件夹".to_owned()),
    }
}

// Create only our fixed directories. Never replace, move or copy an existing
// Windows folder. Refuse symlinks and junctions in the managed structure.
fn ensure_library_folder(path: &Path) -> Result<(), String> {
    match fs::create_dir(path) {
        Ok(()) => return Ok(()),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(format!("无法创建 {}。{}", path.display(), io_message(e))),
    }
    let m = fs::symlink_metadata(path).map_err(io_message)?;
    if !m.is_dir() || m.is_symlink() || fs::read_link(path).is_ok() {
        return Err(format!("{} 已被文件或链接占用，未更改它。", path.display()));
    }
    Ok(())
}

/// The real, possibly redirected Windows Documents location owns the library.
/// A missing or unavailable Documents folder must never redirect user data to
/// the old profile or a different device.
pub fn library_dir(key: &str) -> Result<PathBuf, String> {
    let child = library_child(key)?;
    let docs = known_folder(&FOLDERID_Documents).ok_or("无法定位 Windows 文档文件夹")?;
    let root = docs.join("nearlyMacfile");
    ensure_library_folder(&root)?;
    for &(_, name) in LIBRARY {
        ensure_library_folder(&root.join(name))?;
    }
    Ok(if child.is_empty() {
        root
    } else {
        root.join(child)
    })
}

fn places() -> Value {
    let mut paths = json!({});
    for (name, id) in WINDOWS {
        paths[*name] = json!(known_folder(id));
    }
    if let Some(folder) = paths["win.documents"].as_str() {
        let root = Path::new(folder).join("nearlyMacfile");
        paths["home"] = json!(root);
        for &(name, child) in LIBRARY {
            paths[name] = json!(root.join(child));
        }
    }
    paths
}

fn redirected_folder(path: &Path) -> bool {
    WINDOWS
        .iter()
        .any(|(_, id)| known_folder(id).is_some_and(|root| path.starts_with(root)))
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

pub(crate) fn valid_name(s: &str) -> bool {
    if s.is_empty()
        || s.ends_with(['.', ' '])
        || s.encode_utf16().count() > 255
        || s.chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
    {
        return false;
    }
    // Windows reserves device names even when they have an extension.
    let base = s
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let port = base
        .strip_prefix("COM")
        .or_else(|| base.strip_prefix("LPT"));
    !matches!(
        base.as_str(),
        "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
    ) && !port.is_some_and(|tail| tail.chars().count() == 1 && "0123456789¹²³".contains(tail))
}

fn local_path(input: &str) -> Result<PathBuf, String> {
    let path = Path::new(input);
    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return Err("请输入本地绝对路径，例如 C:\\".into());
    };
    if !matches!(prefix.kind(), Prefix::Disk(_) | Prefix::UNC(_, _))
        || parts.next() != Some(Component::RootDir)
        || !parts.all(|p| match p {
            Component::Normal(name) => name.to_str().is_some_and(valid_name),
            Component::ParentDir | Component::CurDir => true,
            _ => false,
        })
    {
        return Err("仅支持有效的本地磁盘路径".into());
    }
    let path = std::path::absolute(path).map_err(io_message)?;
    // Allow redirected Windows known folders, without opening arbitrary UNC paths.
    if matches!(prefix.kind(), Prefix::UNC(_, _)) {
        return if redirected_folder(&path) {
            Ok(path)
        } else {
            Err("仅支持本机或 Windows 已重定向的文件夹".into())
        };
    }
    let drive = wide(&format!("{}\\", prefix.as_os_str().to_string_lossy()));
    let kind = unsafe { GetDriveTypeW(drive.as_ptr()) };
    if !(matches!(kind, 2 | 3 | 5 | 6) || kind == 4 && redirected_folder(&path)) {
        return Err("本地磁盘不可用".into());
    }
    Ok(path)
}

fn io_message(err: io::Error) -> String {
    match err.kind() {
        io::ErrorKind::NotFound => "找不到此项目，它可能已被移动。".into(),
        io::ErrorKind::PermissionDenied => "没有访问此项目的权限。".into(),
        io::ErrorKind::AlreadyExists => "已存在同名项目，请换一个名称。".into(),
        _ => err.to_string(),
    }
}

fn capacity(path: &str) -> Option<(u64, u64)> {
    let (mut free, mut total) = (0, 0);
    let path = wide(path);
    let ok = unsafe { GetDiskFreeSpaceExW(path.as_ptr(), &mut free, &mut total, null_mut()) };
    (ok != 0).then_some((free, total))
}

// An empty card reader can otherwise make Windows show an "insert disk"
// dialog. Change only this RPC thread's error mode for the duration of a scan.
struct VolumeScan(u32);

impl VolumeScan {
    fn begin() -> Self {
        unsafe {
            let mode = GetThreadErrorMode();
            SetThreadErrorMode(mode | SEM_FAILCRITICALERRORS, null_mut());
            Self(mode)
        }
    }
}

impl Drop for VolumeScan {
    fn drop(&mut self) {
        unsafe {
            SetThreadErrorMode(self.0, null_mut());
        }
    }
}

fn external_descriptor(bytes: &[u8]) -> Option<bool> {
    // Read the two fields we use without interpreting variable-length data
    // or assuming the driver's BOOLEAN values are valid Rust bools.
    let bus = std::mem::offset_of!(STORAGE_DEVICE_DESCRIPTOR, BusType);
    let removable = std::mem::offset_of!(STORAGE_DEVICE_DESCRIPTOR, RemovableMedia);
    let bus = i32::from_ne_bytes(bytes.get(bus..bus + 4)?.try_into().ok()?);
    Some(bytes[removable] != 0 || [BusTypeUsb, BusTypeSd, BusType1394].contains(&bus))
}

fn query_external(letter: char) -> Option<bool> {
    // An external USB HDD/SSD may report DRIVE_FIXED. Request property
    // access only, never raw read/write access. Close before querying space.
    let device = wide(&format!(r"\\.\{letter}:"));
    let query = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceProperty,
        QueryType: PropertyStandardQuery,
        AdditionalParameters: [0],
    };
    let mut buffer = [0u8; 4096];
    let mut used = 0;
    unsafe {
        let handle = CreateFileW(
            device.as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            null(),
            OPEN_EXISTING,
            0,
            null_mut(),
        );
        if handle == INVALID_HANDLE_VALUE {
            return None;
        }
        let ok = DeviceIoControl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            std::ptr::from_ref(&query).cast(),
            std::mem::size_of_val(&query) as u32,
            buffer.as_mut_ptr().cast(),
            buffer.len() as u32,
            &mut used,
            null_mut(),
        );
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
    }
    external_descriptor(buffer.get(..used as usize)?)
}

fn external_fixed(letter: char) -> bool {
    // Reuse the bus classification, never the label or available space.
    // A changed device mapping invalidates the slot even when Windows
    // immediately reassigns the old drive letter.
    type Slot = Option<(Vec<u16>, Instant, bool)>;
    static BUS: Mutex<[Slot; 26]> = Mutex::new([const { None }; 26]);
    let index = (letter as u8 - b'A') as usize;
    let mut mapping = [0; 512];
    let len = unsafe {
        QueryDosDeviceW(
            wide(&format!("{letter}:")).as_ptr(),
            mapping.as_mut_ptr(),
            mapping.len() as u32,
        )
    } as usize;
    if len == 0 {
        return query_external(letter).unwrap_or(false);
    }
    let key = &mapping[..len];
    if let Some((device, since, external)) = &BUS.lock().unwrap_or_else(|e| e.into_inner())[index] {
        if device == key && since.elapsed() < Duration::from_secs(60) {
            return *external;
        }
    }
    let Some(external) = query_external(letter) else {
        return false;
    };
    BUS.lock().unwrap_or_else(|e| e.into_inner())[index] =
        Some((key.to_vec(), Instant::now(), external));
    external
}

fn drives(removable_only: bool) -> Result<Value, String> {
    let _scan = VolumeScan::begin();
    let mask = unsafe { GetLogicalDrives() };
    if mask == 0 {
        return Err(io_message(io::Error::last_os_error()));
    }
    let mut entries = Vec::new();
    for i in 0..26 {
        if mask & (1 << i) == 0 {
            continue;
        }
        let letter = char::from(b'A' + i);
        let path = format!("{letter}:\\");
        let root = wide(&path);
        let kind = unsafe { GetDriveTypeW(root.as_ptr()) };
        let removable = match kind {
            2 => true,
            3 => external_fixed(letter),
            5 | 6 => false,
            _ => continue,
        };
        if removable_only && !removable {
            continue;
        }
        // Never probe the label, space or device descriptor of an optical drive.
        if kind == 5 {
            entries.push(
                json!({"name": format!("光盘驱动器 ({letter}:)"), "dir": true,
                "path": path, "drive": true, "removable": false}),
            );
            continue;
        }
        let space = capacity(&path);
        if removable && !space.is_some_and(|(_, total)| total > 0) {
            continue; // Empty reader, unmounted medium or locked volume.
        }
        let mut buf = [0; 261];
        let ok = unsafe {
            GetVolumeInformationW(
                root.as_ptr(),
                buf.as_mut_ptr(),
                buf.len() as u32,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
                0,
            )
        };
        let len = buf.iter().position(|&n| n == 0).unwrap_or(buf.len());
        let label = if ok != 0 && len > 0 {
            String::from_utf16_lossy(&buf[..len])
        } else if removable {
            "可移动磁盘".into()
        } else if kind == 6 {
            "虚拟磁盘".into()
        } else {
            "本地磁盘".into()
        };
        entries.push(
            json!({"name": format!("{label} ({letter}:)"), "label": label, "dir": true, "path": path,
            "size": space.map(|s| s.1), "free": space.map(|s| s.0), "drive": true, "removable": removable}),
        );
    }
    Ok(Value::Array(entries))
}

fn list(data: &Value, input: &str) -> Result<Value, String> {
    if input == "computer" {
        return Ok(json!({"path": "computer", "entries": drives(false)?}));
    }
    let locations = places();
    let path = if library_child(input).is_ok() {
        library_dir(input)?
    } else {
        local_path(locations[input].as_str().unwrap_or(input))?
    };
    let show_hidden = data["hidden"].as_bool().unwrap_or(false);
    let mut entries = Vec::new();
    let mut skipped = 0;
    for item in fs::read_dir(&path).map_err(io_message)? {
        let Ok(item) = item else {
            skipped += 1;
            continue;
        };
        let Ok(name) = item.file_name().into_string() else {
            skipped += 1;
            continue;
        };
        let Ok(meta) = item.metadata() else {
            skipped += 1;
            continue;
        };
        if !show_hidden
            && (name.starts_with('.')
                || meta.file_attributes() & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM) != 0)
        {
            continue;
        }
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|t| t.as_millis() as u64);
        let dir = meta.is_dir() || meta.file_attributes() & FILE_ATTRIBUTE_DIRECTORY != 0;
        entries.push(json!({"name": name, "dir": dir, "size": meta.len(), "modified": modified}));
    }
    let name = path.to_string_lossy();
    Ok(json!({
        "path": name,
        "parent": (locations["home"].as_str() != Some(name.as_ref())).then(|| path.parent().map_or_else(|| "computer".into(), |p| p.to_string_lossy())),
        "places": locations,
        "free": capacity(&name).map(|p| p.0),
        "entries": entries,
        "skipped": skipped,
    }))
}

fn open(path: &Path, choose: bool) -> Result<Value, String> {
    let meta = fs::metadata(path).map_err(io_message)?;
    if choose && !meta.is_file() {
        return Err("请选择一个普通文件。".into());
    }
    // Never use a command interpreter. Restrict file association launches to documents
    // and media. Programs and shortcuts can be opened from Windows Explorer.
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !meta.is_dir()
        && !matches!(
            ext.as_str(),
            "txt"
                | "md"
                | "rtf"
                | "log"
                | "csv"
                | "pdf"
                | "doc"
                | "docx"
                | "xls"
                | "xlsx"
                | "ppt"
                | "pptx"
                | "odt"
                | "ods"
                | "odp"
                | "epub"
                | "json"
                | "xml"
                | "html"
                | "htm"
                | "png"
                | "jpg"
                | "jpeg"
                | "gif"
                | "bmp"
                | "webp"
                | "tif"
                | "tiff"
                | "ico"
                | "svg"
                | "heic"
                | "mp3"
                | "mp4"
                | "m4a"
                | "mov"
                | "flac"
                | "wav"
                | "ogg"
                | "wma"
                | "wmv"
                | "mkv"
                | "webm"
                | "avi"
                | "aac"
                | "zip"
                | "rar"
                | "7z"
        )
    {
        return Err("请在 Windows 文件资源管理器中打开此类型的文件。".into());
    }
    let path = wide(&path.to_string_lossy());
    if choose {
        let info = OPENASINFO {
            pcszFile: path.as_ptr(),
            pcszClass: null(),
            oaifInFlags: OAIF_EXEC,
        };
        let result = unsafe { SHOpenWithDialog(null_mut(), &info) };
        if result < 0 && result as u32 != 0x800704c7 {
            return Err("无法打开 Windows 应用选择器。".into());
        }
        return Ok(Value::Null);
    }
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            w!("open"),
            path.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("无法打开此项目，请检查 Windows 默认应用设置。".into());
    }
    Ok(Value::Null)
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    if action == "finder.volumes" {
        return drives(true);
    }
    if action == "finder.preview" {
        let input = data["path"].as_str().ok_or("缺少路径")?;
        return preview::load(&local_path(input)?, data["page"].as_u64().unwrap_or(0));
    }
    let _com = crate::system::Apartment::new();
    if !matches!(
        action,
        "finder.list" | "finder.open" | "finder.openWith" | "finder.mkdir"
    ) {
        return edit::handle(action, data);
    }
    let input = data["path"].as_str().ok_or("缺少路径")?;
    match action {
        "finder.list" => list(data, input),
        "finder.open" | "finder.openWith" => open(&local_path(input)?, action == "finder.openWith"),
        "finder.mkdir" => {
            let name = data["name"].as_str().ok_or("缺少名称")?;
            if !valid_name(name) {
                return Err("请输入有效的文件夹名称，不能包含特殊字符或使用保留名称。".into());
            }
            fs::create_dir(local_path(input)?.join(name)).map_err(io_message)?;
            Ok(Value::Null)
        }
        _ => Err("不支持此文件操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distinguishes_usb_disks_from_internal_drives_and_incomplete_replies() {
        use windows_sys::Win32::Storage::FileSystem::{BusTypeNvme, BusTypeSata};
        let mut reply = [0u8; std::mem::size_of::<STORAGE_DEVICE_DESCRIPTOR>()];
        let bus = std::mem::offset_of!(STORAGE_DEVICE_DESCRIPTOR, BusType);
        let media = std::mem::offset_of!(STORAGE_DEVICE_DESCRIPTOR, RemovableMedia);
        for kind in [BusTypeUsb, BusTypeSd, BusType1394, BusTypeNvme, BusTypeSata] {
            reply[bus..bus + 4].copy_from_slice(&kind.to_ne_bytes());
            assert_eq!(
                external_descriptor(&reply),
                Some(![BusTypeNvme, BusTypeSata].contains(&kind))
            );
        }
        reply[media] = 1;
        assert_eq!(external_descriptor(&reply), Some(true));
        assert_eq!(external_descriptor(&reply[..bus + 3]), None);
        assert_eq!(external_descriptor(&[]), None);
    }

    #[test]
    fn folder_names_are_single_non_device_components() {
        for invalid in [
            "", ".", "..", "a\\b", "../x", "a:b", "b.", "a ", "CON.txt", "Com1", "nul", "x\0y",
        ] {
            assert!(!valid_name(invalid), "{invalid:?}");
        }
        for valid in ["文稿 2026", "你好 (1)", ".hidden", "computer", "A&B"] {
            assert!(valid_name(valid), "{valid:?}");
        }
    }

    #[test]
    fn rejects_nonlocal_and_special_paths() {
        for path in [
            "cmd",
            "C:foo",
            r"\\host\share",
            r"\\?\C:\",
            r"\\.\NUL",
            r"C:\a:x",
            "http://example.org",
        ] {
            assert!(local_path(path).is_err(), "{path:?}");
        }
    }

    #[test]
    fn lists_local_project_and_rejects_bad_actions() {
        let project = std::env::current_dir().unwrap();
        let request = json!({"path": project});
        let result = handle("finder.list", &request).unwrap();
        assert_eq!(Path::new(result["path"].as_str().unwrap()), project);
        assert!(result["entries"].is_array());
        assert!(handle("finder.delete", &request).is_err());
    }

    #[test]
    fn library_names_are_fixed_and_separate_from_windows() {
        assert_eq!(library_child("home").unwrap(), "");
        assert_eq!(library_child("videos").unwrap(), "Movies");
        for &(id, dir) in LIBRARY {
            assert_eq!(library_child(id).unwrap(), dir);
            assert!(valid_name(dir));
        }
        for key in ["windows", "win.documents", "../Desktop", r"C:\", "Desktop"] {
            assert!(library_child(key).is_err());
        }
    }
}
