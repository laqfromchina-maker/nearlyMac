//! Import only paths supplied by the native drag/drop event after confirmation.
//! The WebView never selects the source path or supplies a destination.
use serde_json::{json, Value};
use std::{
    fs::{self, File, OpenOptions},
    io,
    mem::size_of,
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt, io::AsRawHandle},
    path::{Path, PathBuf},
};
use windows_sys::Win32::{Storage::FileSystem::*, System::SystemServices::IO_REPARSE_TAG_CLOUD};

fn valid_name(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let port = stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"));
    !name.is_empty()
        && !name.ends_with([' ', '.'])
        && name.encode_utf16().count() <= 255
        && !name.chars().any(|c| {
            c.is_control()
                || r#"\/:*?"<>|"#.contains(c)
                || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
        && !matches!(
            stem.as_str(),
            "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
        )
        && !port.is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s))
}

fn local_path(path: &Path) -> bool {
    let Some(s) = path.to_str() else {
        return false;
    };
    let s = s.trim_end_matches('\\');
    let bytes = s.as_bytes();
    // Validate before Path::components can normalise away "." components.
    bytes.len() > 3
        && bytes[0].is_ascii_alphabetic()
        && &bytes[1..3] == b":\\"
        && s[3..].split('\\').all(valid_name)
}

fn numbered(name: &str, directory: bool, n: u32) -> Option<String> {
    if n == 0 {
        return Some(name.to_owned());
    }
    let ext = if directory {
        None
    } else {
        Path::new(name).extension()
    };
    let ext = ext
        .and_then(|e| e.to_str())
        .map(|e| e.len() + 1)
        .unwrap_or(0);
    let (base, extension) = name.split_at(name.len() - ext);
    let suffix = format!(" ({n}){extension}");
    let mut remaining = 255_usize.checked_sub(suffix.encode_utf16().count())?;
    let stem: String = base
        .chars()
        .take_while(|c| {
            let Some(left) = remaining.checked_sub(c.len_utf16()) else {
                return false;
            };
            remaining = left;
            true
        })
        .collect();
    (!stem.is_empty()).then(|| stem + &suffix)
}

fn cloud_tag(tag: u32) -> bool {
    // Cloud Files placeholders are not junctions. All other reparse points,
    // including mounted folders, name surrogates and symlinks, are rejected.
    tag & !0xf000 == IO_REPARSE_TAG_CLOUD
}

#[derive(Copy, Clone, PartialEq, Eq)]
struct FileId(u32, u32, u32);

struct Pin {
    _handle: File,
    id: FileId,
    directory: bool,
}

impl Pin {
    fn open(path: &Path) -> Result<Self, String> {
        // Pin each path component with no delete/rename sharing. Open the
        // reparse point itself so a junction is never followed during the check.
        let file = OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .open(path)
            .map_err(|e| e.to_string())?;
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
            return Err(io::Error::last_os_error().to_string());
        }
        if info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            let mut attr = FILE_ATTRIBUTE_TAG_INFO::default();
            let ok = unsafe {
                GetFileInformationByHandleEx(
                    file.as_raw_handle(),
                    FileAttributeTagInfo,
                    (&mut attr as *mut FILE_ATTRIBUTE_TAG_INFO).cast(),
                    size_of::<FILE_ATTRIBUTE_TAG_INFO>() as u32,
                )
            };
            if ok == 0 || !cloud_tag(attr.ReparseTag) {
                return Err("不复制符号链接、目录联接或其他重定向项目".into());
            }
        }
        Ok(Self {
            _handle: file,
            id: FileId(
                info.dwVolumeSerialNumber,
                info.nFileIndexHigh,
                info.nFileIndexLow,
            ),
            directory: info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0,
        })
    }

    fn chain(path: &Path) -> Result<Vec<Self>, String> {
        if !local_path(path) {
            return Err("只支持本地绝对路径，不能导入整个驱动器".into());
        }
        let mut parts: Vec<_> = path.ancestors().collect();
        let root = parts.pop().ok_or("无效路径")?;
        let drive: Vec<u16> = root.as_os_str().encode_wide().chain([0]).collect();
        if !matches!(unsafe { GetDriveTypeW(drive.as_ptr()) }, 2 | 3 | 5 | 6) {
            return Err("不支持网络驱动器或无法访问的卷".into());
        }
        parts.into_iter().rev().map(Self::open).collect()
    }
}

fn long_path(path: &Path) -> Vec<u16> {
    r"\\?\"
        .encode_utf16()
        .chain(path.as_os_str().encode_wide())
        .chain([0])
        .collect()
}

fn create_copy(source: &Path, parent: &Path, directory: bool) -> Result<PathBuf, String> {
    let name = source
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| valid_name(s))
        .ok_or("文件名不能安全地用于 Windows 桌面")?;
    let src = long_path(source);
    for n in 0..10_000 {
        let name = numbered(name, directory, n).ok_or("无法为重名项目生成有效的新名称")?;
        let dest = parent.join(name);
        // Both operations exclusively create a new item. Never merge folders or
        // open existing files for writing. CopyFileW also preserves NTFS streams.
        let result = if directory {
            fs::create_dir(&dest)
        } else if unsafe { CopyFileW(src.as_ptr(), long_path(&dest).as_ptr(), 1) } != 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        };
        match result {
            Ok(()) => return Ok(dest),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e)
                if e.kind() == io::ErrorKind::PermissionDenied
                    && fs::symlink_metadata(&dest).is_ok() =>
            {
                continue
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("同名副本过多".into())
}

#[derive(Default)]
struct Report {
    files: usize,
    folders: usize,
    failures: usize,
    errors: Vec<String>,
    items: Vec<Value>,
}

impl Report {
    fn error(&mut self, path: &Path, reason: impl std::fmt::Display) {
        self.failures += 1;
        if self.errors.len() < 10 {
            self.errors.push(format!("{}，{reason}", path.display()));
        }
    }

    fn copy(
        &mut self,
        src: &Path,
        pin: &Pin,
        parent: &Path,
        targets: &mut Vec<FileId>,
        depth: usize,
    ) -> Result<PathBuf, String> {
        if depth > 128 {
            return Err("文件夹层级过深".into());
        }
        // Compare volume/file IDs, so different casing, 8.3 names and drive
        // aliases cannot make us copy the destination back into itself.
        if pin.directory && targets.contains(&pin.id) {
            return Err("不能把桌面或包含桌面的文件夹复制到自身".into());
        }
        if !pin.directory {
            let dest = create_copy(src, parent, false)?;
            self.files += 1;
            return Ok(dest);
        }
        let entries = fs::read_dir(src).map_err(|e| e.to_string())?;
        let dest = create_copy(src, parent, true)?;
        let dest_pin = Pin::open(&dest)?;
        if !dest_pin.directory {
            return Err("目标文件夹不可用".into());
        }
        self.folders += 1;
        targets.push(dest_pin.id);
        for entry in entries {
            match entry {
                Err(e) => self.error(src, e),
                Ok(entry) => {
                    let path = entry.path();
                    if !entry.file_name().to_str().is_some_and(valid_name) {
                        self.error(&path, "文件名无效");
                        continue;
                    }
                    let result = Pin::open(&path)
                        .and_then(|p| self.copy(&path, &p, &dest, targets, depth + 1));
                    if let Err(e) = result {
                        self.error(&path, e);
                    }
                }
            }
        }
        targets.pop();
        Ok(dest)
    }

    fn finish(self, total: usize) -> Value {
        json!({"copied":self.items.len(), "failed":total - self.items.len(),
            "files":self.files, "folders":self.folders, "errors":self.errors, "items":self.items})
    }
}

pub fn import(paths: Vec<PathBuf>) -> Result<Value, String> {
    if paths.is_empty() {
        return Err("没有要复制的项目".into());
    }
    let desktop = crate::finder::library_dir("desktop")?;
    let destination = Pin::chain(&desktop).map_err(|e| format!("无法访问独立桌面，{e}"))?;
    if !destination.last().is_some_and(|p| p.directory) {
        return Err("独立桌面不是文件夹".into());
    }
    let mut targets: Vec<_> = destination.iter().map(|p| p.id).collect();
    let mut report = Report::default();
    for src in &paths {
        let before = report.failures;
        let result = Pin::chain(src).and_then(|pins| {
            let pin = pins.last().ok_or("不能导入整个驱动器")?;
            report.copy(src, pin, &desktop, &mut targets, 0)
        });
        match result {
            Ok(path) if report.failures == before => report.items.push(json!({
                "name":path.file_name().and_then(|s| s.to_str()), "path":path
            })),
            Ok(_) => {} // A partial folder remains available and is counted as failed.
            Err(e) => report.error(src, e),
        }
    }
    Ok(report.finish(paths.len()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_roots_streams_devices_and_traversal() {
        assert!(local_path(Path::new(r"D:\资料\报告.pdf")));
        for raw in [
            r"C:\",
            r"C:.",
            r"D:\A\..\B",
            r"C:\.\dir",
            r"\\server\share\x",
            r"\\?\C:\Users\file",
            r"C:\test.txt:stream",
            r"C:\COM².log",
            r"C:\aux ",
            r"C:\one.",
        ] {
            assert!(!local_path(Path::new(raw)), "{raw}");
        }
        assert!(!cloud_tag(0xa0000003));
        assert!(!cloud_tag(0xa000000c));
        assert!(cloud_tag(IO_REPARSE_TAG_CLOUD));
    }

    #[test]
    fn duplicate_names_keep_the_extension_and_fit_windows() {
        assert_eq!(numbered("a.b.c", false, 1).unwrap(), "a.b (1).c");
        assert_eq!(numbered("a.b", true, 2).unwrap(), "a.b (2)");
        assert_eq!(numbered(".notes", false, 1).unwrap(), ".notes (1)");
        let name = numbered(&format!("{}.txt", "📂".repeat(125)), false, 134).unwrap();
        assert!(valid_name(&name) && name.ends_with(" (134).txt"));
    }

    #[test]
    fn partial_directories_are_failed_but_copies_are_counted() {
        let mut report = Report {
            files: 4,
            folders: 1,
            ..Default::default()
        };
        report.items.push(json!({"name":"file.txt"}));
        for _ in 0..12 {
            report.error(Path::new("x"), "跳过");
        }
        let summary = report.finish(2);
        assert_eq!(summary["failed"], 1);
        assert_eq!(summary["copied"], 1);
        assert_eq!(summary["files"], 4);
        assert_eq!(summary["errors"].as_array().unwrap().len(), 10);
    }
}
