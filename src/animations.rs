//! Pause the native minimize/restore animation and client effects separately.
//! Do not update the user's profile or override a pre-existing accessibility
//! preference when leaving the desktop.
use crate::shell_guard::{RESTORE_FAILED, START_FAILED};
use std::mem::size_of;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Setting {
    Minimize,
    Client,
}
use Setting::*;

fn animation(enabled: bool) -> ANIMATIONINFO {
    ANIMATIONINFO {
        cbSize: size_of::<ANIMATIONINFO>() as u32,
        iMinAnimate: i32::from(enabled),
    }
}

fn read(setting: Setting) -> Option<bool> {
    unsafe {
        match setting {
            Minimize => {
                let mut info = animation(false);
                (SystemParametersInfoW(SPI_GETANIMATION, info.cbSize, (&raw mut info).cast(), 0)
                    != 0)
                    .then_some(info.iMinAnimate != 0)
            }
            Client => {
                let mut enabled = 0i32;
                (SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&raw mut enabled).cast(), 0)
                    != 0)
                    .then_some(enabled != 0)
            }
        }
    }
}

fn set(setting: Setting, enabled: bool) -> bool {
    let mut info = animation(enabled);
    let (action, size, value) = match setting {
        Minimize => (SPI_SETANIMATION, info.cbSize, (&raw mut info).cast()),
        // For SETCLIENTAREAANIMATION pvParam is the value, not a pointer to it.
        Client => (
            SPI_SETCLIENTAREAANIMATION,
            0,
            usize::from(enabled) as *mut _,
        ),
    };
    // No SPIF_UPDATEINIFILE. Notify asynchronously so an unresponsive app can't
    // hold the rollback path hostage via a synchronous WM_SETTINGCHANGE.
    unsafe {
        if SystemParametersInfoW(action, size, value, 0) == 0 {
            return false;
        }
        SendNotifyMessageW(HWND_BROADCAST, WM_SETTINGCHANGE, action as usize, 0);
    }
    read(setting) == Some(enabled)
}

fn session(
    mut get: impl FnMut(Setting) -> Option<bool>,
    mut change: impl FnMut(Setting, bool) -> bool,
    wait: impl FnOnce(),
) -> Result<(), i32> {
    let original = [(Minimize, get(Minimize)), (Client, get(Client))];
    if original[0].1.is_none() {
        return Err(START_FAILED);
    }
    let mut changed = Vec::new();
    let mut active = true;
    for (setting, value) in original {
        if value == Some(true) {
            // A failed verification may still have changed the system.
            changed.push(setting);
            if !change(setting, false) {
                active = false;
                break;
            }
        }
    }
    if active {
        wait();
    }
    let mut restored = true;
    for setting in changed.into_iter().rev() {
        if get(setting) != Some(true) {
            restored &= change(setting, true);
        }
    }
    if !restored {
        Err(RESTORE_FAILED)
    } else if !active {
        Err(START_FAILED)
    } else {
        Ok(())
    }
}

pub fn hold(wait: impl FnOnce()) -> Result<(), i32> {
    session(read, set, wait)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn preserves_each_original_preference_on_eof() {
        for mask in 0..4 {
            let values = Cell::new([mask & 1 != 0, mask & 2 != 0]);
            let original = values.get();
            let mut calls = vec![];
            assert_eq!(
                session(
                    |s| Some(values.get()[s as usize]),
                    |s, v| {
                        let mut pair = values.get();
                        pair[s as usize] = v;
                        values.set(pair);
                        calls.push((s, v));
                        true
                    },
                    || assert_eq!(values.get(), [false, false])
                ),
                Ok(())
            );
            assert_eq!(original, values.get());
            assert_eq!(calls.len(), original.iter().filter(|&&on| on).count() * 2);
        }
    }

    #[test]
    fn restores_after_partial_failure_and_reports_restore_failure() {
        let mut calls = vec![];
        let mut reads = 0;
        assert_eq!(
            session(
                |_| {
                    reads += 1;
                    Some(reads <= 2)
                },
                |s, v| {
                    calls.push((s, v));
                    s != Client || v
                },
                || panic!()
            ),
            Err(START_FAILED)
        );
        assert_eq!(
            calls,
            [
                (Minimize, false),
                (Client, false),
                (Client, true),
                (Minimize, true)
            ]
        );
        assert_eq!(
            session(|_| None, |_, _| panic!(), || panic!()),
            Err(START_FAILED)
        );
        let mut first = true;
        assert_eq!(
            session(
                |s| if s == Client {
                    None
                } else {
                    Some(std::mem::take(&mut first))
                },
                |_, v| !v,
                || {}
            ),
            Err(RESTORE_FAILED)
        );
    }
}
