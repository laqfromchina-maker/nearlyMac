//! A separate pipe owner for each reversible Windows change. The desktop UI
//! never waits on Explorer or a settings broadcast. Closing the write end,
//! including when the UI process crashes, tells the helper to restore.
use std::{
    io::{self, Read, Write},
    os::windows::{io::AsRawHandle, process::CommandExt},
    process::{Child, Command, Stdio},
    ptr::{null, null_mut},
};
use windows_sys::{
    w,
    Win32::{
        Foundation::{CloseHandle, WAIT_ABANDONED, WAIT_OBJECT_0},
        Storage::FileSystem::{GetFileType, FILE_TYPE_PIPE},
        System::{
            Pipes::PeekNamedPipe,
            Threading::{CreateMutexW, ReleaseMutex, WaitForSingleObject, CREATE_NO_WINDOW},
        },
    },
};

#[derive(Clone, Copy)]
pub enum Effect {
    Taskbar,
    Animations,
}

impl Effect {
    fn arg(self) -> &'static str {
        match self {
            Self::Taskbar => "--taskbar-session",
            Self::Animations => "--animation-session",
        }
    }
    fn header(self) -> &'static [u8] {
        match self {
            Self::Taskbar => b"nearlyMac\0taskbar\0temporary-autohide\0v2\n",
            Self::Animations => b"nearlyMac\0windows-animations\0temporary\0v1\n",
        }
    }
    fn title(self) -> &'static str {
        match self {
            Self::Taskbar => "任务栏",
            Self::Animations => "动画",
        }
    }
}

pub const START_FAILED: i32 = 21;
pub const RESTORE_FAILED: i32 = 22;

fn handshake(effect: Effect, mut input: impl Read) -> bool {
    let mut bytes = vec![0; effect.header().len()];
    input.read_exact(&mut bytes).is_ok() && bytes == effect.header()
}

fn connected(stdin: &io::Stdin) -> bool {
    let mut available = 0;
    unsafe {
        PeekNamedPipe(
            stdin.as_raw_handle(),
            null_mut(),
            0,
            null_mut(),
            &mut available,
            null_mut(),
        ) != 0
            && available == 0
    }
}

// Serialize overlapping exit/relaunch so we never snapshot another helper's
// temporary state as the user's original preference.
pub fn helper(effect: Effect) {
    let mut input = io::stdin();
    if unsafe { GetFileType(input.as_raw_handle()) } != FILE_TYPE_PIPE
        || !handshake(effect, &mut input)
    {
        return;
    }
    let name = match effect {
        Effect::Taskbar => w!("Local\\nearlyMac.Taskbar.Lease"),
        Effect::Animations => w!("Local\\nearlyMac.Animations.Lease"),
    };
    let mutex = unsafe { CreateMutexW(null(), 0, name) };
    if mutex.is_null()
        || !matches!(
            unsafe { WaitForSingleObject(mutex, 7000) },
            WAIT_OBJECT_0 | WAIT_ABANDONED
        )
    {
        std::process::exit(START_FAILED);
    }
    let result = if !connected(&input) {
        Ok(())
    } else {
        match effect {
            Effect::Taskbar => crate::taskbar::hold(|| connected(&input)),
            Effect::Animations => crate::animations::hold(|| {
                let _ = input.read(&mut [0]);
            }),
        }
    };
    unsafe {
        ReleaseMutex(mutex);
        CloseHandle(mutex);
    }
    if let Err(code) = result {
        std::process::exit(code);
    }
}

fn launch(effect: Effect) -> io::Result<Child> {
    let mut child = Command::new(std::env::current_exe()?)
        .arg(effect.arg())
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    child
        .stdin
        .as_mut()
        .ok_or_else(|| io::Error::other("无法建立控制管道"))?
        .write_all(effect.header())?;
    Ok(child)
}

pub struct Guard {
    effect: Effect,
    child: Option<Child>,
    failed: bool,
}

impl Guard {
    pub fn new(effect: Effect) -> Self {
        Self {
            effect,
            child: None,
            failed: false,
        }
    }

    pub fn release(&mut self) {
        if let Some(child) = self.child.as_mut() {
            drop(child.stdin.take());
        }
        self.failed = false;
    }

    pub fn update(&mut self, active: bool) -> Result<(), String> {
        if !active {
            self.release();
        }
        let name = self.effect.title();
        if let Some(child) = self.child.as_mut() {
            let running = child.stdin.is_some();
            let status = match child.try_wait() {
                Ok(None) => return Ok(()),
                Ok(Some(status)) => status,
                Err(e) => {
                    self.child = None;
                    self.failed = active;
                    return Err(format!("无法检查 Windows {name}状态（{e}）"));
                }
            };
            self.child = None;
            if running || !status.success() {
                self.failed = active;
                return Err(match status.code() {
                    Some(START_FAILED) => format!("未能临时关闭 Windows {name}，请检查系统设置"),
                    Some(RESTORE_FAILED) => format!("未能完整还原 Windows {name}，请检查系统设置"),
                    _ => format!("辅助进程意外退出，请检查 Windows {name}设置"),
                });
            }
        }
        if active && !self.failed {
            self.child = Some(launch(self.effect).map_err(|e| {
                self.failed = true;
                format!("无法启动 Windows {name}辅助进程（{e}）")
            })?);
        }
        Ok(())
    }
}

impl Drop for Guard {
    fn drop(&mut self) {
        self.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn helpers_require_a_complete_matching_handshake() {
        for effect in [Effect::Taskbar, Effect::Animations] {
            let input = effect.header();
            assert!(handshake(effect, input));
            assert!(!handshake(effect, &input[..input.len() - 1]));
            assert!(!handshake(effect, &[0; 64][..]));
        }
        assert!(!handshake(Effect::Taskbar, Effect::Animations.header()));
        assert!(!handshake(Effect::Animations, Effect::Taskbar.header()));
    }
}
