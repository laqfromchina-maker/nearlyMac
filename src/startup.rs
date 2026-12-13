//! A single per-user login item. Keep the last command separately so that a
//! missing Run value after the first launch means "removed", not "reinstall".
use std::{io, path::Path};
use windows_sys::{
    core::PCWSTR,
    w,
    Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, ERROR_SUCCESS},
        System::Registry::*,
    },
};

const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const APPROVED: PCWSTR =
    w!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run");
// Preserve the original value name, including Explorer's approval state,
// when upgrading from Luma.exe to nearlyMac.exe.
const ITEM: PCWSTR = w!("LumaDesktop");
const SETTINGS: PCWSTR = w!("Software\\LumaDesktop");
const SAVED: PCWSTR = w!("LoginItemV1");
const COLLISION: &str = "同名启动项已被其他程序或用户修改，nearlyMac 未更改它";

fn check(code: u32) -> Result<(), String> {
    if code == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(format!(
            "无法管理登录启动项 · {}",
            io::Error::from_raw_os_error(code as i32)
        ))
    }
}

fn read(key: PCWSTR, name: PCWSTR, kind: u32) -> Result<Option<Vec<u16>>, String> {
    let mut buffer = [0u16; 512];
    let mut bytes = size_of_val(&buffer) as u32;
    let mut actual = 0;
    let code = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key,
            name,
            RRF_RT_ANY | RRF_NOEXPAND,
            &mut actual,
            buffer.as_mut_ptr().cast(),
            &mut bytes,
        )
    };
    if matches!(code, ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND) {
        return Ok(None);
    }
    check(code)?;
    if actual != kind || bytes & 1 != 0 {
        return Err(COLLISION.into());
    }
    Ok(Some(buffer[..bytes as usize / 2].to_vec()))
}

fn read_text(key: PCWSTR, name: PCWSTR) -> Result<Option<String>, String> {
    read(key, name, REG_SZ)?
        .map(|value| {
            let value = value.strip_suffix(&[0]).ok_or(COLLISION)?;
            String::from_utf16(value).map_err(|_| COLLISION.to_string())
        })
        .transpose()
}

fn write(key: PCWSTR, name: PCWSTR, value: &str) -> Result<(), String> {
    let data: Vec<_> = value.encode_utf16().chain([0]).collect();
    let mut handle = std::ptr::null_mut();
    unsafe {
        check(RegCreateKeyW(HKEY_CURRENT_USER, key, &mut handle))?;
        let code = RegSetValueExW(
            handle,
            name,
            0,
            REG_SZ,
            data.as_ptr().cast(),
            (data.len() * 2) as u32,
        );
        RegCloseKey(handle);
        check(code)
    }
}

fn command(path: &Path) -> Result<String, String> {
    let text = path.to_str().ok_or("程序路径包含无效字符")?;
    if !path.is_absolute() || text.contains(['"', '\0']) {
        return Err("登录启动需要有效的绝对路径".into());
    }
    let quoted = format!("\"{text}\"");
    if quoted.encode_utf16().count() > 260 {
        return Err("程序路径过长，无法添加到登录启动项".into());
    }
    Ok(quoted)
}

fn quoted_path(value: &str) -> Option<&Path> {
    let path = Path::new(value.strip_prefix('"')?.strip_suffix('"')?);
    (command(path).as_deref() == Ok(value)).then_some(path)
}

fn renamed_in_place(previous: &str, current: &str) -> bool {
    let Some(path) = quoted_path(current) else {
        return false;
    };
    if !path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("nearlyMac.exe"))
    {
        return false;
    }
    // Construct the only eligible predecessor from the running executable's
    // directory. Do not follow arbitrary paths or accept extra arguments.
    command(&path.with_file_name("Luma.exe"))
        .is_ok_and(|expected| expected.eq_ignore_ascii_case(previous))
}

fn missing(previous: &str) -> bool {
    let Some(path) = quoted_path(previous) else {
        return false;
    };
    match path.metadata() {
        Ok(meta) => !meta.is_file(),
        // A permission or transient I/O error is not proof of removal.
        Err(e) => e.kind() == io::ErrorKind::NotFound,
    }
}

#[derive(Debug, PartialEq)]
enum Action {
    Keep(bool),
    Install,
    Remove,
}

fn decide(
    requested: Option<bool>,
    current: &str,
    registered: Option<&str>,
    saved: Option<&str>,
    approved: Option<bool>,
    old_missing: impl FnOnce(&str) -> bool,
) -> Result<Action, String> {
    if let Some(old) = registered {
        if old != current && saved != Some(old) {
            return Err(COLLISION.into());
        }
    }
    if approved == Some(false) {
        if requested == Some(true) {
            return Err(
                "请先在 Windows 设置的“应用 → 启动”中启用 nearlyMac（原 LumaDesktop）".into(),
            );
        }
        return Ok(Action::Keep(false));
    }
    if requested == Some(false) {
        return Ok(if registered.is_some() {
            Action::Remove
        } else {
            Action::Keep(false)
        });
    }
    Ok(match registered {
        // The ownership and user-choice checks above also apply to upgrades.
        Some(old) if old != current && (renamed_in_place(old, current) || old_missing(old)) => {
            Action::Install
        }
        Some(_) => Action::Keep(true),
        None if requested == Some(true) || (saved.is_none() && approved.is_none()) => {
            Action::Install
        }
        None => Action::Keep(false),
    })
}

fn configure(requested: Option<bool>) -> Result<bool, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let current = command(&exe)?;
    let saved = read_text(SETTINGS, SAVED)?;
    let registered = read_text(RUN, ITEM)?;
    // Explorer owns this binary value. Treat unknown approval formats
    // conservatively and leave them alone, even on an explicit enable.
    let approved =
        read(APPROVED, ITEM, REG_BINARY)?.map(|v| matches!(v.as_slice(), [2 | 6, 0, ..]));
    let action = decide(
        requested,
        &current,
        registered.as_deref(),
        saved.as_deref(),
        approved,
        missing,
    )?;
    if let Action::Keep(enabled) = action {
        if saved.is_some() && (registered.is_none() || saved == registered) {
            return Ok(enabled);
        }
    }

    // Persist the ownership record before first registration. An automatic
    // launch never retries a removed item; the switch can explicitly enable it.
    let record = if action == Action::Install {
        &current
    } else {
        registered.as_deref().unwrap_or("")
    };
    if read_text(RUN, ITEM)? != registered {
        return Err(COLLISION.into());
    }
    if saved.as_deref() != Some(record) {
        write(SETTINGS, SAVED, record)?;
    }
    match action {
        Action::Keep(enabled) => Ok(enabled),
        Action::Install => {
            if let Err(e) = write(RUN, ITEM, &current) {
                if let Some(old) = saved {
                    let _ = write(SETTINGS, SAVED, &old);
                }
                return Err(e);
            }
            Ok(true)
        }
        Action::Remove => {
            check(unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, ITEM) })?;
            Ok(false)
        }
    }
}

pub fn init() -> Result<bool, String> {
    configure(None)
}

pub fn set(enabled: bool) -> Result<bool, String> {
    configure(Some(enabled))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quoted_executable_only() {
        let path = Path::new(r"C:\桌面 应用\Luma (x64).exe");
        assert_eq!(command(path).unwrap(), "\"C:\\桌面 应用\\Luma (x64).exe\"");
        assert!(command(Path::new("relative.exe")).is_err());
        assert!(command(Path::new("C:\\foo.exe\" --other")).is_err());
        assert!(command(Path::new(&format!("C:\\{}.exe", "a".repeat(255)))).is_err());
    }

    #[test]
    fn respects_user_choices_and_other_installations() {
        use Action::*;
        let auto = |run, last, approved, gone| decide(None, "new", run, last, approved, |_| gone);
        assert_eq!(auto(None, None, None, false), Ok(Install));
        assert_eq!(auto(None, Some("old"), None, false), Ok(Keep(false)));
        assert_eq!(
            auto(Some("old"), Some("old"), Some(false), true),
            Ok(Keep(false))
        );
        assert_eq!(auto(Some("old"), Some("old"), None, false), Ok(Keep(true)));
        assert_eq!(auto(Some("old"), Some("old"), None, true), Ok(Install));
        assert!(auto(Some("other"), Some("old"), None, true).is_err());
        assert!(decide(Some(false), "new", Some("other"), None, None, |_| true).is_err());
        assert_eq!(
            decide(Some(false), "new", Some("new"), None, None, |_| false),
            Ok(Remove)
        );
        assert_eq!(
            decide(Some(true), "new", None, Some("new"), None, |_| false),
            Ok(Install)
        );
    }

    #[test]
    fn upgrades_owned_sibling_even_if_old_executable_remains() {
        let current = r#""C:\桌面 应用\nearlyMac.exe""#;
        let old = r#""C:\桌面 应用\Luma.exe""#;
        for approved in [None, Some(true)] {
            assert_eq!(
                decide(None, current, Some(old), Some(old), approved, |_| false),
                Ok(Action::Install)
            );
        }
        assert!(renamed_in_place(r#""c:\桌面 应用\luma.EXE""#, current));
        assert!(!renamed_in_place(r#""C:\别处\Luma.exe""#, current));
        assert!(!renamed_in_place(r#""C:\桌面 应用\other.exe""#, current));
        assert!(!renamed_in_place(
            r#""C:\桌面 应用\Luma.exe" --other"#,
            current
        ));
        assert!(!renamed_in_place(
            old,
            r#""C:\桌面 应用\nearlyMac-test.exe""#
        ));
        assert!(!renamed_in_place(
            old,
            r#""C:\桌面 应用\nearlyMac.exe" --other"#
        ));
    }

    #[test]
    fn upgrade_preserves_removed_disabled_and_unowned_items() {
        let current = r#""C:\Apps\nearlyMac.exe""#;
        let old = r#""C:\Apps\Luma.exe""#;
        assert_eq!(
            decide(None, current, None, Some(old), None, |_| false),
            Ok(Action::Keep(false))
        );
        assert_eq!(
            decide(None, current, Some(old), Some(old), Some(false), |_| false),
            Ok(Action::Keep(false))
        );
        assert_eq!(
            decide(Some(false), current, Some(old), Some(old), None, |_| false),
            Ok(Action::Remove)
        );
        assert!(decide(None, current, Some(old), None, None, |_| false).is_err());
        assert!(decide(None, current, Some(old), Some(current), None, |_| false).is_err());
        let unrelated = r#""C:\Older\Luma.exe""#;
        assert_eq!(
            decide(
                None,
                current,
                Some(unrelated),
                Some(unrelated),
                None,
                |_| false
            ),
            Ok(Action::Keep(true))
        );
    }
}
