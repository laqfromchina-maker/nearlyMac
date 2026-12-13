//! The webview can suggest a filename, never a filesystem destination.
//! Always ask through a native dialog rooted at the independent Documents folder.
use base64::prelude::*;
use serde_json::{json, Value};
use std::{
    ffi::OsString,
    fs::{self, File},
    io::{self, Read, Write},
    os::windows::ffi::{OsStrExt, OsStringExt},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};
use windows::{
    core::{w, HSTRING},
    Win32::{
        Foundation::HWND,
        System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
        UI::Shell::{Common::COMDLG_FILTERSPEC, *},
    },
};
use windows_sys::Win32::{
    Storage::FileSystem::{MoveFileW, ReplaceFileW},
    System::Com::CoTaskMemFree,
    UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
};

const MAX_BYTES: usize = 16 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Open,
    Save,
    Mail,
}

fn allowed(name: &str, mode: Mode) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(
        stem.as_str(),
        "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
    ) || stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s));
    if reserved
        || name.eq_ignore_ascii_case("desktop.ini")
        || name.chars().any(|c| {
            c.is_control()
                || r#"\/:*?"<>|"#.contains(c)
                || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
    {
        return false;
    }
    let ext = Path::new(name)
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if mode == Mode::Mail {
        return ext == "eml";
    }
    matches!(
        ext.as_str(),
        "txt" | "md" | "log" | "csv" | "json" | "toml" | "yaml" | "yml" | "ini"
    )
}

fn select(mode: Mode, suggested: &str) -> Result<Option<PathBuf>, String> {
    let _com = crate::system::Apartment::new();
    let initial = crate::finder::library_dir("documents")?;
    let result =
        show(mode, suggested, &initial).map_err(|e| format!("无法打开文件对话框 · {e}"))?;
    if let Some(path) = &result {
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or_default();
        if !path.is_absolute() || !allowed(name, mode) {
            return Err(if mode == Mode::Mail {
                "请选择 .eml 文件"
            } else {
                "请使用受支持的纯文本扩展名，如 .txt 或 .md"
            }
            .into());
        }
        match fs::symlink_metadata(path) {
            Ok(m) if !m.is_file() || m.is_symlink() => {
                return Err("请选择普通文件，不能使用链接".into())
            }
            Ok(_) => {}
            Err(e) if mode != Mode::Open && e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(result)
}

fn show(mode: Mode, suggested: &str, dir: &Path) -> windows::core::Result<Option<PathBuf>> {
    unsafe {
        let cls = if mode == Mode::Open {
            FileOpenDialog
        } else {
            FileSaveDialog
        };
        let dialog: IFileDialog = CoCreateInstance(&cls, None, CLSCTX_INPROC_SERVER)?;
        let folder: IShellItem =
            SHCreateItemFromParsingName(&HSTRING::from(dir.as_os_str()), None)?;
        dialog.SetFolder(&folder)?;
        let flags = dialog.GetOptions()?
            | FOS_NOCHANGEDIR
            | FOS_FORCEFILESYSTEM
            | FOS_PATHMUSTEXIST
            | FOS_NODEREFERENCELINKS
            | FOS_DONTADDTORECENT;
        dialog.SetOptions(match mode {
            Mode::Open => flags | FOS_FILEMUSTEXIST,
            Mode::Save => flags | FOS_NOREADONLYRETURN | FOS_OVERWRITEPROMPT,
            // Mail exports only create a new copy. Do not offer to replace a file.
            Mode::Mail => (flags | FOS_NOREADONLYRETURN) & !FOS_OVERWRITEPROMPT,
        })?;
        let (title, filter, extension) = match mode {
            Mode::Mail => (
                w!("导出纯文本邮件副本"),
                COMDLG_FILTERSPEC {
                    pszName: w!("邮件文件 (*.eml)"),
                    pszSpec: w!("*.eml"),
                },
                w!("eml"),
            ),
            _ => (
                if mode == Mode::Save {
                    w!("另存为 UTF-8 文稿")
                } else {
                    w!("打开文稿")
                },
                COMDLG_FILTERSPEC {
                    pszName: w!("纯文本文稿"),
                    pszSpec: w!("*.txt;*.md;*.csv;*.log;*.json;*.toml;*.yaml;*.yml;*.ini"),
                },
                w!("txt"),
            ),
        };
        dialog.SetTitle(title)?;
        dialog.SetFileTypes(&[filter])?;
        dialog.SetDefaultExtension(extension)?;
        if mode != Mode::Open {
            let name = if allowed(suggested, mode) {
                suggested
            } else if mode == Mode::Mail {
                "邮件.eml"
            } else {
                "未命名.txt"
            };
            dialog.SetFileName(&HSTRING::from(name))?;
        }
        let owner = GetForegroundWindow();
        let mut pid = 0;
        GetWindowThreadProcessId(owner, &mut pid);
        if let Err(e) = dialog.Show((pid == std::process::id()).then_some(HWND(owner))) {
            if e.code().0 as u32 == 0x800704C7 {
                return Ok(None);
            }
            return Err(e);
        }
        let s = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let path = PathBuf::from(OsString::from_wide(s.as_wide()));
        CoTaskMemFree(s.0.cast());
        Ok(Some(path))
    }
}

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}

// Write to an exclusively created sibling first so failed writes never
// truncate the selected document. A new destination must not replace a file.
fn store(path: &Path, bytes: &[u8], replace: bool) -> io::Result<()> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let stamp = NEXT.fetch_add(1, Ordering::Relaxed);
    let temp = path.with_file_name(format!(".nearlyMac-{}-{stamp}.tmp", std::process::id()));
    let mut file = File::create_new(&temp)?;
    let written = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = written.and_then(|_| {
        let src = wide(&temp);
        let dst = wide(path);
        let ok = unsafe {
            if replace {
                ReplaceFileW(
                    dst.as_ptr(),
                    src.as_ptr(),
                    std::ptr::null(),
                    0,
                    std::ptr::null(),
                    std::ptr::null(),
                )
            } else {
                MoveFileW(src.as_ptr(), dst.as_ptr())
            }
        };
        if ok == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        }
    });
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

pub(crate) fn export_mail(name: &str, body: &str) -> Result<Value, String> {
    let Some(path) = select(Mode::Mail, name)? else {
        return Ok(Value::Bool(false));
    };
    store(&path, body.as_bytes(), false).map_err(|e| {
        if e.kind() == io::ErrorKind::AlreadyExists {
            "邮件副本已存在，请换个文件名".into()
        } else {
            e.to_string()
        }
    })?;
    Ok(Value::Bool(true))
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    match action {
        "document.open" => {
            let Some(path) = select(Mode::Open, "")? else {
                return Ok(Value::Null);
            };
            let mut bytes = Vec::new();
            File::open(&path)
                .map_err(|e| e.to_string())?
                .take((MAX_BYTES + 1) as u64)
                .read_to_end(&mut bytes)
                .map_err(|e| e.to_string())?;
            if bytes.len() > MAX_BYTES {
                return Err("文稿过大，支持最多 16 MB".into());
            }
            Ok(
                json!({"name":path.file_name().unwrap_or_default().to_string_lossy(),"data":BASE64_STANDARD.encode(bytes)}),
            )
        }
        "document.save" => {
            let content = data["text"].as_str().ok_or("缺少文稿内容")?;
            if content.contains('\0') {
                return Err("文稿包含无效字符".into());
            }
            let suggested = data["name"].as_str().unwrap_or_default();
            let Some(path) = select(Mode::Save, suggested)? else {
                return Ok(Value::Null);
            };
            // Save dialogs require an explicit overwrite confirmation for existing files.
            let replace = path.try_exists().map_err(|e| e.to_string())?;
            store(&path, content.as_bytes(), replace).map_err(|e| e.to_string())?;
            Ok(json!({"name":path.file_name().unwrap_or_default().to_string_lossy()}))
        }
        _ => Err("未知文稿操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn text_extensions_only() {
        for n in [
            "report.doc.exe",
            "test.ps1",
            "demo.cmd",
            "my.txt:foo.txt",
            "NUL.txt",
            "..\\x.md",
            "desktop.ini",
            "x.hta",
            "a.eml",
        ] {
            assert!(!allowed(n, Mode::Save), "{n}");
        }
        assert!(allowed("草稿 1.MD", Mode::Save));
        assert!(allowed("邮件.eml", Mode::Mail));
    }
    #[test]
    fn never_clobber_without_replace() {
        let dir = std::env::temp_dir().join(format!("document-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let file = dir.join("原始文稿.txt");
        store(&file, b"original", false).unwrap();
        assert!(store(&file, b"changed", false).is_err());
        assert_eq!(fs::read(&file).unwrap(), b"original");
        store(&file, b"confirmed", true).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"confirmed");
        fs::remove_file(file).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
