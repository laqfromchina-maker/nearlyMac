//! Auto-hide gives maximized windows the full work area. Hide the verified
//! Explorer bars too, so they don't pop up over the Dock at the bottom edge.
use crate::shell_guard::{RESTORE_FAILED, START_FAILED};
use std::{
    mem::size_of,
    ptr::{null, null_mut},
    thread,
    time::{Duration, Instant},
};
use windows_sys::{
    w,
    Win32::{
        Foundation::HWND,
        UI::{
            Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
            Shell::{SHAppBarMessage, ABM_GETSTATE, ABM_SETSTATE, ABS_AUTOHIDE, APPBARDATA},
            WindowsAndMessaging::*,
        },
    },
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Bar {
    hwnd: HWND,
    pid: u32,
}

fn explorer_pid() -> u32 {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(GetShellWindow(), &mut pid);
    }
    pid
}

fn bars() -> Vec<Bar> {
    let pid = explorer_pid();
    let mut result = Vec::new();
    if pid == 0 {
        return result;
    }
    for class in [w!("Shell_TrayWnd"), w!("Shell_SecondaryTrayWnd")] {
        let mut hwnd = null_mut();
        for _ in 0..64 {
            hwnd = unsafe { FindWindowExW(null_mut(), hwnd, class, null()) };
            if hwnd.is_null() {
                break;
            }
            let mut owner = 0;
            unsafe {
                GetWindowThreadProcessId(hwnd, &mut owner);
            }
            if pid == owner {
                result.push(Bar { hwnd, pid });
            }
        }
    }
    result
}

impl Bar {
    fn visible(self) -> bool {
        unsafe { IsWindowVisible(self.hwnd) != 0 }
    }
    fn show(self, visible: bool) -> bool {
        let mut owner = 0;
        unsafe {
            GetWindowThreadProcessId(self.hwnd, &mut owner);
            if self.pid != owner {
                return false;
            }
            SetWindowPos(
                self.hwnd,
                null_mut(),
                0,
                0,
                0,
                0,
                SWP_ASYNCWINDOWPOS
                    | SWP_NOACTIVATE
                    | SWP_NOZORDER
                    | SWP_NOOWNERZORDER
                    | SWP_NOSIZE
                    | SWP_NOMOVE
                    | if visible {
                        SWP_SHOWWINDOW
                    } else {
                        SWP_HIDEWINDOW
                    },
            ) != 0
        }
    }
}

fn taskbar_state() -> Option<(APPBARDATA, u32)> {
    let hwnd = unsafe { FindWindowW(w!("Shell_TrayWnd"), null()) };
    if hwnd.is_null() {
        return None;
    }
    let mut owner = 0;
    unsafe {
        GetWindowThreadProcessId(hwnd, &mut owner);
    }
    if owner == 0 || owner != explorer_pid() {
        return None;
    }
    let mut bar = APPBARDATA {
        cbSize: size_of::<APPBARDATA>() as u32,
        hWnd: hwnd,
        ..Default::default()
    };
    let state = unsafe { SHAppBarMessage(ABM_GETSTATE, &mut bar) } as u32;
    Some((bar, state))
}

fn auto_hide() -> Option<bool> {
    taskbar_state().map(|(_, flags)| flags & ABS_AUTOHIDE != 0)
}

fn flags_for(flags: u32, hidden: bool) -> u32 {
    if hidden {
        flags | ABS_AUTOHIDE
    } else {
        flags & !ABS_AUTOHIDE
    }
}

fn apply(hidden: bool) -> bool {
    // Explorer can briefly have no taskbar during a restart. Allow longer for
    // restoration. SETSTATE always returns TRUE, so verify using GETSTATE.
    for _ in 0..if hidden { 1 } else { 6 } {
        if let Some((mut bar, current)) = taskbar_state() {
            let target = flags_for(current, hidden);
            if target == current {
                return true;
            }
            bar.lParam = target as isize;
            unsafe {
                SHAppBarMessage(ABM_SETSTATE, &mut bar);
            }
        }
        for _ in 0..10 {
            thread::sleep(Duration::from_millis(75));
            if auto_hide() == Some(hidden) {
                return true;
            }
        }
    }
    false
}

// The shell may re-show a bar after ABM_SETSTATE or a display change.
// Wake our own thread on Explorer's show events, then re-enumerate and
// verify ownership outside the callback. Polling still covers a lost hook.
struct ShellEvents {
    pid: u32,
    hook: HWINEVENTHOOK,
}

unsafe extern "system" fn wake(_: HWINEVENTHOOK, _: u32, _: HWND, _: i32, _: i32, _: u32, _: u32) {
    // Delivery itself wakes MsgWaitForMultipleObjectsEx.
}

impl ShellEvents {
    fn new(pid: u32) -> Self {
        let hook = if pid == 0 {
            null_mut()
        } else {
            unsafe {
                SetWinEventHook(
                    EVENT_OBJECT_SHOW,
                    EVENT_OBJECT_SHOW,
                    null_mut(),
                    Some(wake),
                    pid,
                    0,
                    WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
                )
            }
        };
        Self { pid, hook }
    }
    fn wait(&self, settling: bool) {
        unsafe {
            MsgWaitForMultipleObjectsEx(
                0,
                null(),
                if settling { 16 } else { 180 },
                QS_ALLINPUT,
                MWMO_INPUTAVAILABLE,
            );
            let mut msg = MSG::default();
            while PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) != 0 {
                DispatchMessageW(&msg);
            }
        }
    }
}
impl Drop for ShellEvents {
    fn drop(&mut self) {
        if !self.hook.is_null() {
            unsafe {
                UnhookWinEvent(self.hook);
            }
        }
    }
}

// Keep ownership of only the windows this helper actually hid. Explorer
// rebuilds secondary bars on hotplug and may briefly show them on activation.
fn suppress(mut connected: impl FnMut() -> bool) -> Result<(), i32> {
    let mut events = ShellEvents::new(explorer_pid());
    let mut ours = Vec::new();
    let mut result = Ok(());
    let mut failures = 0;
    let mut settling_until = Instant::now() + Duration::from_millis(700);
    let mut previous = Vec::new();
    while connected() {
        let current = bars();
        if current != previous {
            let pid = explorer_pid();
            if events.pid != pid {
                events = ShellEvents::new(pid);
            }
            // A restarted Explorer may lose the work-area adjustment.
            if !current.is_empty() && auto_hide() == Some(false) && !apply(true) {
                result = Err(START_FAILED);
                break;
            }
            settling_until = Instant::now() + Duration::from_millis(700);
            previous = current.clone();
        }
        // Preserve the record during short shell restarts, even when the
        // desktop handle temporarily disappears during display changes.
        ours.retain(|b: &Bar| unsafe { IsWindow(b.hwnd) != 0 });
        let mut failed = false;
        for bar in current {
            if !bar.visible() {
                continue;
            }
            if bar.show(false) {
                if !ours.contains(&bar) {
                    ours.push(bar);
                }
            } else {
                failed = true;
            }
        }
        failures = if failed { failures + 1 } else { 0 };
        if failures >= 5 {
            result = Err(START_FAILED);
            break;
        }
        events.wait(Instant::now() < settling_until);
    }
    drop(events);
    // Queue a show even if a preceding asynchronous hide has not run yet.
    // Only touch an original HWND that still belongs to the Explorer shell.
    for n in 0..12 {
        let current = bars();
        ours.retain(|bar| {
            if !current.contains(bar) {
                return unsafe { IsWindow(bar.hwnd) != 0 };
            }
            if n != 0 && bar.visible() {
                return false;
            }
            bar.show(true);
            true
        });
        if ours.is_empty() {
            return result;
        }
        thread::sleep(Duration::from_millis(50));
    }
    Err(RESTORE_FAILED)
}

fn session(
    initial: Option<bool>,
    mut change: impl FnMut(bool) -> bool,
    wait: impl FnOnce() -> Result<(), i32>,
) -> Result<(), i32> {
    let already_hidden = initial.ok_or(START_FAILED)?;
    let result = if already_hidden || change(true) {
        wait()
    } else {
        Err(START_FAILED)
    };
    // Roll back an unconfirmed write too, but never undo a pre-existing setting.
    if !already_hidden && !change(false) {
        return Err(RESTORE_FAILED);
    }
    result
}

pub fn hold(connected: impl FnMut() -> bool) -> Result<(), i32> {
    session(auto_hide(), apply, || suppress(connected))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eof_restores_only_our_change() {
        let mut changes = vec![];
        let result = session(
            Some(false),
            |v| {
                changes.push(v);
                true
            },
            || Ok(()),
        );
        assert_eq!(result, Ok(()));
        assert_eq!(changes, [true, false]);
        let mut waited = false;
        assert_eq!(
            session(
                Some(true),
                |_| panic!(),
                || {
                    waited = true;
                    Ok(())
                }
            ),
            Ok(())
        );
        assert!(waited);
        assert_eq!(session(None, |_| panic!(), || panic!()), Err(START_FAILED));
    }

    #[test]
    fn still_restores_when_activation_is_uncertain() {
        assert_eq!(session(Some(false), |v| !v, || panic!()), Err(START_FAILED));
        assert_eq!(session(Some(false), |v| v, || Ok(())), Err(RESTORE_FAILED));
        let mut changes = vec![];
        assert_eq!(
            session(
                Some(false),
                |v| {
                    changes.push(v);
                    true
                },
                || Err(START_FAILED)
            ),
            Err(START_FAILED)
        );
        assert_eq!(changes, [true, false]);
        assert_eq!(flags_for(2, true), 3);
        assert_eq!(flags_for(3, false), 2);
    }
}
