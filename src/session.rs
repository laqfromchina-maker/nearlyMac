//! Explicit, user-initiated actions in the desktop's ≈ menu.
use serde_json::Value;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, Ordering};
use windows_sys::Win32::{
    Foundation::{CloseHandle, GetLastError, ERROR_SUCCESS, HANDLE},
    Security::{
        AdjustTokenPrivileges, LookupPrivilegeValueW, SE_PRIVILEGE_ENABLED, SE_SHUTDOWN_NAME,
        TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES, TOKEN_QUERY,
    },
    System::{
        Power::SetSuspendState,
        Shutdown::{
            ExitWindowsEx, LockWorkStation, EWX_LOGOFF, EWX_POWEROFF, EWX_REBOOT,
            SHTDN_REASON_FLAG_PLANNED,
        },
        Threading::{GetCurrentProcess, OpenProcessToken},
    },
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Action {
    Sleep,
    Restart,
    Shutdown,
    Lock,
    SignOut,
}

fn parse(data: &Value, preview: bool) -> Result<Action, String> {
    if preview {
        return Err("预览模式下不能更改 Windows 会话".into());
    }
    let action = match data["action"].as_str() {
        Some("sleep") => Action::Sleep,
        Some("restart") => Action::Restart,
        Some("shutdown") => Action::Shutdown,
        Some("lock") => Action::Lock,
        Some("signOut") => Action::SignOut,
        _ => return Err("不支持此系统操作".into()),
    };
    if matches!(action, Action::Restart | Action::Shutdown | Action::SignOut)
        && data["confirmed"] != true
    {
        return Err("请先确认系统操作".into());
    }
    Ok(action)
}

// ExitWindowsEx and SetSuspendState check the calling process. Temporarily
// enable only the existing shutdown right, preserving its exact prior state.
struct ShutdownRight {
    token: HANDLE,
    previous: TOKEN_PRIVILEGES,
}
impl Drop for ShutdownRight {
    fn drop(&mut self) {
        unsafe {
            if self.previous.PrivilegeCount > 0 {
                AdjustTokenPrivileges(self.token, 0, &self.previous, 0, null_mut(), null_mut());
            }
            CloseHandle(self.token);
        }
    }
}

fn shutdown_right() -> Result<ShutdownRight, String> {
    let denied = || "Windows 未授予当前账户执行此电源操作的权限".to_owned();
    unsafe {
        let mut privileges = TOKEN_PRIVILEGES {
            PrivilegeCount: 1,
            ..Default::default()
        };
        privileges.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
        if LookupPrivilegeValueW(null(), SE_SHUTDOWN_NAME, &mut privileges.Privileges[0].Luid) == 0
        {
            return Err(denied());
        }
        let mut token = null_mut();
        if OpenProcessToken(
            GetCurrentProcess(),
            TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY,
            &mut token,
        ) == 0
        {
            return Err(denied());
        }
        let mut scope = ShutdownRight {
            token,
            previous: Default::default(),
        };
        let mut returned = 0;
        // AdjustTokenPrivileges may succeed with ERROR_NOT_ALL_ASSIGNED.
        let ok = AdjustTokenPrivileges(
            token,
            0,
            &privileges,
            std::mem::size_of::<TOKEN_PRIVILEGES>() as u32,
            &mut scope.previous,
            &mut returned,
        ) != 0
            && GetLastError() == ERROR_SUCCESS;
        if !ok {
            return Err(denied());
        }
        Ok(scope)
    }
}

fn perform(action: Action) -> Result<Value, String> {
    let _right = match action {
        Action::Restart | Action::Shutdown | Action::Sleep => Some(shutdown_right()?),
        _ => None,
    };
    // Let Windows ask other applications to save, and allow a user to
    // cancel. Do not close the desktop prematurely or use force flags.
    let ok = unsafe {
        match action {
            Action::Sleep => SetSuspendState(false, false, false),
            Action::Lock => LockWorkStation() != 0,
            Action::SignOut => ExitWindowsEx(EWX_LOGOFF, 0) != 0,
            Action::Restart => ExitWindowsEx(EWX_REBOOT, SHTDN_REASON_FLAG_PLANNED) != 0,
            Action::Shutdown => ExitWindowsEx(EWX_POWEROFF, SHTDN_REASON_FLAG_PLANNED) != 0,
        }
    };
    if ok {
        Ok(Value::Null)
    } else {
        Err(format!(
            "Windows 无法执行此操作（{}）",
            std::io::Error::last_os_error()
        ))
    }
}

static PENDING: AtomicBool = AtomicBool::new(false);
pub fn request(data: &Value, preview: bool) -> Result<Value, String> {
    let action = parse(data, preview)?;
    if PENDING.swap(true, Ordering::AcqRel) {
        return Err("已有系统操作正在进行".into());
    }
    let result = perform(action);
    PENDING.store(false, Ordering::Release);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_explicit_actions_in_normal_mode() {
        for (name, expected) in [
            ("sleep", Action::Sleep),
            ("restart", Action::Restart),
            ("shutdown", Action::Shutdown),
            ("lock", Action::Lock),
            ("signOut", Action::SignOut),
        ] {
            let data = json!({"action": name, "confirmed": true});
            assert_eq!(parse(&data, false), Ok(expected));
            assert!(parse(&data, true).is_err());
        }
        for invalid in [json!(null), json!({"action":"force"}), json!({"action":32})] {
            assert!(parse(&invalid, false).is_err());
        }
    }

    #[test]
    fn ending_a_session_requires_a_boolean_confirmation() {
        for name in ["restart", "shutdown", "signOut"] {
            assert!(parse(&json!({"action":name}), false).is_err());
            for value in [json!("true"), json!(false), json!(1)] {
                assert!(parse(&json!({"action":name, "confirmed":value}), false).is_err());
            }
        }
        for name in ["sleep", "lock"] {
            assert!(parse(&json!({"action":name}), false).is_ok());
        }
    }
}
