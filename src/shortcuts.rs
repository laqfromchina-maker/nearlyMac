//! Only the desktop and task-switching gestures are handled here. This module
//! owns no settings, files or network clients. All state dies with its worker.
use super::{EventProxy, Message};
use std::{
    cell::{Cell, RefCell},
    mem::size_of,
    ptr::{null, null_mut},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    thread::{self, JoinHandle},
};
use windows_sys::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
    UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};

const HOTKEY: i32 = 0x4c44;
const WAKE: u32 = WM_APP + 51;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Action {
    Desktop,
    Next,
    Prev,
    Commit,
    Cancel,
}

const ACTIONS: [&str; 5] = ["desktop", "next", "prev", "commit", "cancel"];

#[derive(Default, Debug, Clone, Copy)]
struct Modifiers {
    win: bool,
    alt: bool,
    shift: bool,
    ctrl: bool,
}

#[derive(Default, Debug, Clone, Copy)]
struct State {
    // When RegisterHotKey succeeds, the hook never processes D.
    desktop_fallback: bool,
    switcher: bool,
    active: bool,
    d_held: bool,
    tab_held: bool,
    esc_held: bool,
}

impl State {
    // Consume matching key-up events even when the modifier is released first.
    // Always forward modifier transitions so Windows never retains a stuck key.
    fn apply(&mut self, key: u16, up: bool, m: Modifiers) -> (bool, Option<Action>) {
        if matches!(key, VK_LMENU | VK_RMENU | VK_MENU) && up && self.active && !m.alt {
            self.active = false;
            return (false, Some(Action::Commit));
        }
        let held = match key {
            VK_D if self.desktop_fallback => &mut self.d_held,
            VK_TAB if self.switcher => &mut self.tab_held,
            VK_ESCAPE if self.switcher => &mut self.esc_held,
            _ => return (false, None),
        };
        if *held {
            *held = !up;
            return (true, None);
        }
        if up || m.ctrl {
            return (false, None);
        }
        let action = match key {
            VK_D if m.win && !m.alt && !m.shift => Action::Desktop,
            VK_TAB if m.alt && !m.win => {
                self.active = true;
                if m.shift {
                    Action::Prev
                } else {
                    Action::Next
                }
            }
            VK_ESCAPE if self.active && !m.win => {
                self.active = false;
                Action::Cancel
            }
            _ => return (false, None),
        };
        *held = true;
        (true, Some(action))
    }
}

struct Worker {
    thread_id: u32,
    worker: JoinHandle<()>,
    stop: Arc<AtomicBool>,
    config: (bool, bool),
}

thread_local! {
    // configure/shutdown are called on the UI thread, hook state on its own thread.
    static OWNER: RefCell<Option<Worker>> = const { RefCell::new(None) };
    static KEYS: Cell<State> = Cell::new(State::default());
}

// Only the fallback needs this. Forwarding Win-up without any intervening
// key looks like a lone Windows key to Explorer. Mark the chord using an
// unassigned, nonprinting VK. Do not synthesize modifier presses or releases.
fn mark_win_chord() -> bool {
    let events = [0, KEYEVENTF_KEYUP].map(|flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: 0xe8,
                dwFlags: flags,
                ..Default::default()
            },
        },
    });
    unsafe { SendInput(2, events.as_ptr(), size_of::<INPUT>() as i32) == 2 }
}

unsafe extern "system" fn keyboard(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    let pass = || CallNextHookEx(null_mut(), code, w, l);
    if code != HC_ACTION as i32 || l == 0 {
        return pass();
    }
    let event = &*(l as *const KBDLLHOOKSTRUCT);
    let key = event.vkCode as u16;
    if event.flags & LLKHF_INJECTED != 0
        || !matches!(
            key,
            VK_D | VK_TAB | VK_ESCAPE | VK_MENU | VK_LMENU | VK_RMENU
        )
    {
        return pass();
    }
    let mut state = KEYS.get();
    let up = event.flags & LLKHF_UP != 0;
    // Query only modifiers other than the key in this transition: the async
    // state for the transitioning key itself is not updated until we return.
    let down = |vk: u16| GetAsyncKeyState(vk as i32) < 0;
    let modifiers = match key {
        VK_LMENU | VK_RMENU | VK_MENU if up && state.active => Modifiers {
            alt: key == VK_LMENU && down(VK_RMENU) || key == VK_RMENU && down(VK_LMENU),
            ..Modifiers::default()
        },
        VK_D if state.desktop_fallback => Modifiers {
            win: down(VK_LWIN) || down(VK_RWIN),
            ctrl: down(VK_CONTROL),
            shift: down(VK_SHIFT),
            alt: event.flags & LLKHF_ALTDOWN != 0 || down(VK_MENU),
        },
        VK_TAB | VK_ESCAPE if state.switcher => Modifiers {
            win: down(VK_LWIN) || down(VK_RWIN),
            ctrl: down(VK_CONTROL),
            shift: down(VK_SHIFT),
            alt: event.flags & LLKHF_ALTDOWN != 0 || down(VK_MENU),
        },
        _ => return pass(),
    };
    let (consume, action) = state.apply(key, up, modifiers);
    if let Some(action) = action {
        // If Windows blocks the marker, leave its original chord intact.
        if action == Action::Desktop && !mark_win_chord() {
            return pass();
        }
        if PostThreadMessageW(GetCurrentThreadId(), WAKE, action as usize, 0) == 0 {
            return pass();
        }
    }
    KEYS.set(state);
    if consume {
        1
    } else {
        pass()
    }
}

fn run(
    desktop: bool,
    switcher: bool,
    proxy: EventProxy,
    stop: Arc<AtomicBool>,
    ready: mpsc::Sender<Result<u32, String>>,
) {
    unsafe {
        // Ensure the thread owns a message queue before handing out its ID.
        let mut msg = MSG::default();
        PeekMessageW(&mut msg, null_mut(), 0, 0, PM_NOREMOVE);
        let registered =
            desktop && RegisterHotKey(null_mut(), HOTKEY, MOD_WIN | MOD_NOREPEAT, VK_D as u32) != 0;
        let desktop_fallback = desktop && !registered;
        KEYS.set(State {
            desktop_fallback,
            switcher,
            ..State::default()
        });
        let mut hook = null_mut();
        let mut startup = Ok(GetCurrentThreadId());
        // Alt+Tab requires transitions (release to commit, Esc to cancel), which
        // WM_HOTKEY cannot provide. WH_KEYBOARD_LL runs in this thread only.
        if desktop_fallback || switcher {
            hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), GetModuleHandleW(null()), 0);
            if hook.is_null() {
                startup = Err(format!(
                    "无法启用桌面快捷键，已恢复系统默认行为。{}",
                    std::io::Error::last_os_error()
                ));
            }
        }
        let installed = startup.is_ok();
        if ready.send(startup).is_ok() && installed {
            while !stop.load(Ordering::Acquire) && GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                let shortcut = match msg.message {
                    WM_HOTKEY if registered && msg.wParam == HOTKEY as usize => "desktop",
                    WAKE => match ACTIONS.get(msg.wParam) {
                        Some(&name) => name,
                        None => continue,
                    },
                    _ => continue,
                };
                if proxy.send_event(Message::Shortcut(shortcut)).is_err() {
                    break;
                }
            }
        }
        if !hook.is_null() {
            UnhookWindowsHookEx(hook);
        }
        if registered {
            UnregisterHotKey(null_mut(), HOTKEY);
        }
        if KEYS.get().active {
            let _ = proxy.send_event(Message::Shortcut("cancel"));
        }
    }
}

/// Call on the event-loop thread only, outside preview mode.
pub fn configure(desktop: bool, switcher: bool, proxy: EventProxy) -> Result<(), String> {
    let config = (desktop, switcher);
    if OWNER.with(|owner| {
        owner
            .borrow()
            .as_ref()
            .is_some_and(|w| w.config == config && !w.worker.is_finished())
    }) {
        return Ok(());
    }
    shutdown();
    if !desktop && !switcher {
        return Ok(());
    }
    let (ready, rx) = mpsc::channel();
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let worker = thread::Builder::new()
        .name("luma-shortcuts".into())
        .spawn(move || run(desktop, switcher, proxy, flag, ready))
        .map_err(|e| format!("无法启动桌面快捷键。{e}"))?;
    match rx
        .recv()
        .unwrap_or_else(|_| Err("快捷键服务初始化失败".into()))
    {
        Ok(thread_id) => {
            OWNER.with(|owner| {
                *owner.borrow_mut() = Some(Worker {
                    thread_id,
                    worker,
                    stop,
                    config,
                })
            });
            Ok(())
        }
        Err(e) => {
            let _ = worker.join();
            Err(e)
        }
    }
}

pub fn shutdown() {
    if let Some(w) = OWNER.with(|owner| owner.take()) {
        w.stop.store(true, Ordering::Release);
        if !w.worker.is_finished() {
            unsafe {
                PostThreadMessageW(w.thread_id, WM_QUIT, 0, 0);
            }
        }
        let _ = w.worker.join();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn enabled() -> State {
        State {
            desktop_fallback: true,
            switcher: true,
            ..Default::default()
        }
    }

    #[test]
    fn win_d_is_exact_and_does_not_repeat() {
        let mut keys = enabled();
        let chord = Modifiers {
            win: true,
            ..Default::default()
        };
        for m in [
            Modifiers::default(),
            Modifiers {
                ctrl: true,
                ..chord
            },
            Modifiers {
                shift: true,
                ..chord
            },
            Modifiers { alt: true, ..chord },
        ] {
            assert_eq!(keys.apply(VK_D, false, m), (false, None));
        }
        assert_eq!(
            keys.apply(VK_D, false, chord),
            (true, Some(Action::Desktop))
        );
        assert_eq!(keys.apply(VK_D, false, chord), (true, None));
        assert_eq!(keys.apply(VK_D, true, Modifiers::default()), (true, None));
        assert_eq!(keys.apply(VK_D, false, Modifiers::default()), (false, None));
    }

    #[test]
    fn reverse_and_commit_only_after_last_alt_release() {
        let mut keys = enabled();
        let alt = Modifiers {
            alt: true,
            ..Default::default()
        };
        assert_eq!(keys.apply(VK_TAB, false, alt), (true, Some(Action::Next)));
        assert_eq!(keys.apply(VK_TAB, true, alt), (true, None));
        assert_eq!(
            keys.apply(VK_TAB, false, Modifiers { shift: true, ..alt }),
            (true, Some(Action::Prev))
        );
        assert_eq!(keys.apply(VK_LMENU, true, alt), (false, None));
        assert_eq!(
            keys.apply(VK_RMENU, true, Modifiers::default()),
            (false, Some(Action::Commit))
        );
        assert_eq!(keys.apply(VK_TAB, true, Modifiers::default()), (true, None));
    }

    #[test]
    fn escape_cancels_and_other_combinations_pass_through() {
        let mut keys = enabled();
        let alt = Modifiers {
            alt: true,
            ..Default::default()
        };
        assert_eq!(keys.apply(VK_ESCAPE, false, alt), (false, None));
        assert_eq!(
            keys.apply(VK_TAB, false, Modifiers { ctrl: true, ..alt }),
            (false, None)
        );
        assert_eq!(
            keys.apply(VK_TAB, false, Modifiers { win: true, ..alt }),
            (false, None)
        );
        assert_eq!(keys.apply(VK_TAB, false, alt), (true, Some(Action::Next)));
        assert_eq!(
            keys.apply(VK_ESCAPE, false, alt),
            (true, Some(Action::Cancel))
        );
        assert_eq!(
            keys.apply(VK_LMENU, true, Modifiers::default()),
            (false, None)
        );
        assert_eq!(State::default().apply(VK_TAB, false, alt), (false, None));
    }
}
