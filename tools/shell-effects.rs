//! Explicit opt-in Windows integration check. Run on an idle desktop without
//! nearlyMac. The real helper executables restore both settings on pipe EOF.
use std::{
    io::Write,
    mem::size_of,
    process::{Child, Command, Stdio},
    ptr::{null, null_mut},
    thread,
    time::{Duration, Instant},
};
use windows_sys::{
    w,
    Win32::{
        Foundation::RECT,
        UI::{
            Shell::{SHAppBarMessage, ABM_GETSTATE, ABS_AUTOHIDE, APPBARDATA},
            WindowsAndMessaging::*,
        },
    },
};

#[derive(Debug, Copy, Clone, PartialEq, Eq)]
struct State {
    minimize: bool,
    client: bool,
    auto_hide: bool,
    visible: bool,
    work: [i32; 4],
}

fn state() -> State {
    let mut effect = ANIMATIONINFO {
        cbSize: size_of::<ANIMATIONINFO>() as u32,
        ..Default::default()
    };
    let mut client = 0i32;
    unsafe {
        let main = FindWindowW(w!("Shell_TrayWnd"), null());
        assert!(!main.is_null(), "requires Explorer");
        let mut bar = APPBARDATA {
            cbSize: size_of::<APPBARDATA>() as u32,
            hWnd: main,
            ..Default::default()
        };
        let mut r = RECT::default();
        assert_ne!(
            SystemParametersInfoW(SPI_GETANIMATION, effect.cbSize, (&raw mut effect).cast(), 0),
            0
        );
        assert_ne!(
            SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&raw mut client).cast(), 0),
            0
        );
        assert_ne!(
            SystemParametersInfoW(SPI_GETWORKAREA, 0, (&raw mut r).cast(), 0),
            0
        );
        State {
            minimize: effect.iMinAnimate != 0,
            client: client != 0,
            auto_hide: SHAppBarMessage(ABM_GETSTATE, &mut bar) as u32 & ABS_AUTOHIDE != 0,
            visible: IsWindowVisible(main) != 0,
            work: [r.left, r.top, r.right, r.bottom],
        }
    }
}

struct Owner(Child);
impl Owner {
    fn start(arg: &str, header: &[u8]) -> Self {
        let child = Command::new(env!("CARGO_BIN_EXE_nearly-mac"))
            .arg(arg)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let mut owner = Self(child);
        owner.0.stdin.as_mut().unwrap().write_all(header).unwrap();
        owner
    }
    fn close(&mut self) -> std::process::ExitStatus {
        drop(self.0.stdin.take());
        self.0.wait().unwrap()
    }
}
impl Drop for Owner {
    fn drop(&mut self) {
        drop(self.0.stdin.take());
        let _ = self.0.wait();
    }
}

fn wait_for(predicate: impl Fn(State) -> bool) -> State {
    let start = Instant::now();
    loop {
        let result = state();
        if predicate(result) || start.elapsed() > Duration::from_secs(5) {
            return result;
        }
        thread::sleep(Duration::from_millis(80));
    }
}

// Use a real top-level Win32 window, fully transparent and non-activating.
// Its maximized frame should span the space previously reserved for Explorer.
fn maximize_probe(work: [i32; 4]) {
    unsafe {
        let hwnd = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
            w!("STATIC"),
            w!("nearlyMac work area probe"),
            WS_OVERLAPPEDWINDOW | WS_MAXIMIZE,
            work[0] + 20,
            work[1] + 20,
            320,
            200,
            null_mut(),
            null_mut(),
            null_mut(),
            null(),
        );
        assert!(!hwnd.is_null());
        assert_ne!(SetLayeredWindowAttributes(hwnd, 0, 0, LWA_ALPHA), 0);
        SetWindowPos(
            hwnd,
            null_mut(),
            0,
            0,
            0,
            0,
            SWP_SHOWWINDOW | SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOMOVE | SWP_NOSIZE,
        );
        let mut frame = RECT::default();
        let maximized = IsZoomed(hwnd) != 0 && IsWindowVisible(hwnd) != 0;
        let measured = GetWindowRect(hwnd, &mut frame) != 0;
        let shell = state();
        DestroyWindow(hwnd);
        assert!(maximized && measured, "probe did not maximize");
        let [left, top, right, bottom] = work;
        assert!(
            frame.left <= left
                && frame.top <= top
                && frame.right >= right
                && frame.bottom >= bottom
        );
        assert_eq!(shell.work, work);
        assert!(
            shell.auto_hide && !shell.visible,
            "Explorer resurfaced on maximize"
        );
        println!(
            "maximized test frame {:?}",
            [frame.left, frame.top, frame.right, frame.bottom]
        );
    }
}

#[test]
#[ignore = "temporarily changes Explorer auto-hide and animation effects on an idle Windows desktop"]
fn temporary_effects_restore_on_pipe_close() {
    assert!(
        unsafe { FindWindowW(null(), w!("nearlyMac 桌面")) }.is_null(),
        "exit nearlyMac before testing"
    );
    let before = state();
    println!("before {before:?}");
    let mut animation = Owner::start(
        "--animation-session",
        b"nearlyMac\0windows-animations\0temporary\0v1\n",
    );
    let mut taskbar = Owner::start(
        "--taskbar-session",
        b"nearlyMac\0taskbar\0temporary-autohide\0v2\n",
    );
    let active = wait_for(|s| !s.minimize && !s.client && s.auto_hide && !s.visible);
    // Allow Explorer's own pending hide animation to settle first.
    thread::sleep(Duration::from_millis(750));
    maximize_probe(state().work);
    let samples: Vec<_> = (0..10)
        .map(|_| {
            thread::sleep(Duration::from_millis(60));
            state()
        })
        .collect();
    let steady = state();
    if std::env::var_os("NEARLYMAC_TEST_ABRUPT_EXIT").is_some() {
        // Exit only the test owner without executing Drop. The desktop helpers
        // must detect the lost parent pipe and independently restore both settings.
        let applied = [active, steady]
            .into_iter()
            .chain(samples)
            .all(|s| !s.minimize && !s.client && s.auto_hide && !s.visible);
        std::process::exit(if applied { 0 } else { 1 });
    }
    let bar_result = taskbar.close();
    let intermediate = wait_for(|s| {
        s.auto_hide == before.auto_hide && s.visible == before.visible && s.work == before.work
    });
    let animation_result = animation.close();
    let after = wait_for(|s| s == before);
    println!(
        "active {active:?}\nsteady {steady:?}\nbar restored {intermediate:?}\nafter {after:?}"
    );
    assert_eq!(after, before, "desktop preferences changed");
    assert!(
        bar_result.success() && animation_result.success(),
        "{bar_result} {animation_result}"
    );
    for s in [active, steady].into_iter().chain(samples) {
        assert!(
            !s.minimize && !s.client && s.auto_hide && !s.visible,
            "not all effects applied"
        );
    }
    assert_eq!(
        intermediate,
        State {
            minimize: false,
            client: false,
            ..before
        }
    );
    let child = Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "temporary_effects_restore_on_pipe_close",
            "--ignored",
            "--test-threads=1",
        ])
        .env("NEARLYMAC_TEST_ABRUPT_EXIT", "1")
        .stdout(Stdio::null())
        .status()
        .unwrap();
    let recovered = wait_for(|s| s == before);
    println!("after abrupt owner termination {recovered:?}");
    assert_eq!(
        recovered, before,
        "desktop not restored after loss of parent"
    );
    assert!(child.success(), "child could not apply both effects");
}
