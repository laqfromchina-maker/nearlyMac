//! A helper holds a temporary Windows taskbar setting for the lifetime of a pipe.
//! Neither the webview nor the settings UI owns the restoration logic.
use std::{
    io::{self, Read, Write},
    mem::size_of,
    os::windows::{io::AsRawHandle, process::CommandExt},
    process::{Child, Command, Stdio},
    ptr::null,
    thread,
    time::Duration,
};
use windows_sys::{
    w,
    Win32::{
        Storage::FileSystem::{GetFileType, FILE_TYPE_PIPE},
        System::Threading::CREATE_NO_WINDOW,
        UI::{
            Shell::{SHAppBarMessage, ABM_GETSTATE, ABM_SETSTATE, ABS_AUTOHIDE, APPBARDATA},
            WindowsAndMessaging::FindWindowW,
        },
    },
};

const START: &[u8] = b"nearlyMac\0taskbar\0temporary-autohide\0v1\n";
const START_FAILED: i32 = 21;
const RESTORE_FAILED: i32 = 22;

fn taskbar_state() -> Option<(APPBARDATA, u32)> {
    let hwnd = unsafe { FindWindowW(w!("Shell_TrayWnd"), null()) };
    if hwnd.is_null() {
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

fn session(
    mut pipe: impl Read,
    initial: impl FnOnce() -> Option<bool>,
    mut change: impl FnMut(bool) -> bool,
) -> Result<(), i32> {
    let mut header = [0; START.len()];
    if pipe.read_exact(&mut header).is_err() || header != START {
        return Ok(());
    }
    let already_hidden = initial().ok_or(START_FAILED)?;
    let active = already_hidden || change(true);
    if active {
        // The parent writes only the header. EOF, an I/O error or an unexpected
        // byte ends the lease, including when the parent process crashes.
        let _ = pipe.read(&mut [0]);
    }
    // If activation could not be verified it might still have taken effect.
    // An existing auto-hide setting, on the other hand, is never ours to change.
    if !already_hidden && !change(false) {
        return Err(RESTORE_FAILED);
    }
    if active {
        Ok(())
    } else {
        Err(START_FAILED)
    }
}

/// Dispatch before initializing the single-instance lock, startup or WebViews.
pub fn helper() {
    let input = io::stdin();
    if unsafe { GetFileType(input.as_raw_handle()) } != FILE_TYPE_PIPE {
        return;
    }
    if let Err(code) = session(input.lock(), auto_hide, apply) {
        std::process::exit(code);
    }
}

fn launch() -> io::Result<Child> {
    let mut child = Command::new(std::env::current_exe()?)
        .arg("--taskbar-session")
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    child
        .stdin
        .as_mut()
        .ok_or_else(|| io::Error::other("无法建立任务栏控制管道"))?
        .write_all(START)?;
    Ok(child)
}

pub struct Taskbar {
    child: Option<Child>,
    failed: bool,
}

impl Taskbar {
    pub fn new() -> Self {
        Self {
            child: None,
            failed: false,
        }
    }

    fn release(&mut self) {
        if let Some(child) = self.child.as_mut() {
            drop(child.stdin.take());
        }
    }

    pub fn update(&mut self, active: bool) -> Result<(), String> {
        if !active {
            self.release();
            self.failed = false;
        }
        if let Some(child) = self.child.as_mut() {
            let running = child.stdin.is_some();
            // Never wait on the UI thread. Explorer can send synchronous window
            // messages during restoration. A new lease waits for the old one.
            let status = match child.try_wait() {
                Ok(None) => return Ok(()),
                Ok(Some(status)) => status,
                Err(e) => {
                    self.child = None;
                    self.failed = active;
                    return Err(format!("无法检查任务栏状态（{e}）"));
                }
            };
            self.child = None;
            if running || !status.success() {
                self.failed = active;
                return Err(match status.code() {
                    Some(START_FAILED) => "Windows 未能启用任务栏自动隐藏",
                    Some(RESTORE_FAILED) => "未能还原任务栏，请检查 Windows 任务栏设置",
                    _ => "任务栏辅助进程意外退出，请检查 Windows 任务栏设置",
                }
                .into());
            }
        }
        // A failure is reported once. Do not retry every 300 ms.
        if active && !self.failed {
            match launch() {
                Ok(child) => self.child = Some(child),
                Err(e) => {
                    self.failed = true;
                    return Err(format!("无法启动任务栏辅助进程（{e}）"));
                }
            }
        }
        Ok(())
    }
}

impl Drop for Taskbar {
    fn drop(&mut self) {
        self.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_a_complete_handshake() {
        for input in [&START[..START.len() - 1], &[0; START.len()][..]] {
            assert_eq!(session(input, || panic!(), |_| panic!()), Ok(()));
        }
    }

    #[test]
    fn eof_restores_only_our_change() {
        let mut changes = vec![];
        assert_eq!(
            session(
                START,
                || Some(false),
                |v| {
                    changes.push(v);
                    true
                }
            ),
            Ok(())
        );
        assert_eq!(changes, [true, false]);
        assert_eq!(session(START, || Some(true), |_| panic!()), Ok(()));
        assert_eq!(session(START, || None, |_| panic!()), Err(START_FAILED));
    }

    #[test]
    fn still_restores_when_activation_is_uncertain() {
        assert_eq!(
            session(START, || Some(false), |hidden| !hidden),
            Err(START_FAILED)
        );
        assert_eq!(
            session(START, || Some(false), |hidden| hidden),
            Err(RESTORE_FAILED)
        );
        assert_eq!(flags_for(2, true), 3);
        assert_eq!(flags_for(3, false), 2);
    }
}
