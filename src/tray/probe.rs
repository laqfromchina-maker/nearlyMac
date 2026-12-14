//! Exercise the actual notification area without opening a user's apps.
use super::*;
use std::{
    ptr::{null, null_mut},
    sync::atomic::AtomicU32,
};
use windows_sys::w;
use windows_sys::Win32::{
    Foundation::{HWND as RawWindow, LPARAM, LRESULT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::Shell::*,
};

const CALLBACK: u32 = WM_APP + 2;
static RECEIVED: AtomicU32 = AtomicU32::new(0);

unsafe extern "system" fn on_event(hwnd: RawWindow, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if message == CALLBACK {
        let code = l as u32 & 0xffff;
        if matches!(
            code,
            WM_LBUTTONDOWN | WM_LBUTTONDBLCLK | WM_LBUTTONUP | NIN_SELECT | 1025
        ) {
            println!("received tray event 0x{code:x}");
            RECEIVED.fetch_or(
                if code == WM_LBUTTONDBLCLK { 2 } else { 1 },
                Ordering::Release,
            );
        }
        return 0;
    }
    DefWindowProcW(hwnd, message, w, l)
}

struct Probe(NOTIFYICONDATAW);
impl Drop for Probe {
    fn drop(&mut self) {
        unsafe {
            Shell_NotifyIconW(NIM_DELETE, &self.0);
            DestroyWindow(self.0.hWnd);
        }
    }
}
fn pump(ms: u64) {
    let start = Instant::now();
    let mut msg = MSG::default();
    while start.elapsed() < Duration::from_millis(ms) {
        unsafe {
            while PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) != 0 {
                DispatchMessageW(&msg);
            }
        }
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
#[ignore = "registers, activates and removes a dedicated notification icon on a real Windows desktop"]
fn notification_icon_round_trip() {
    let name = format!("nearlyMacTrayTest-{}", std::process::id());
    let mut data = NOTIFYICONDATAW {
        cbSize: size_of::<NOTIFYICONDATAW>() as u32,
        uID: std::process::id() & 0xffff,
        uFlags: NIF_MESSAGE | NIF_TIP | NIF_ICON,
        uCallbackMessage: CALLBACK,
        ..Default::default()
    };
    for (d, s) in data.szTip.iter_mut().zip(name.encode_utf16()) {
        *d = s;
    }
    unsafe {
        let class = WNDCLASSW {
            hInstance: GetModuleHandleW(null()),
            lpfnWndProc: Some(on_event),
            lpszClassName: w!("nearlyMac.NotificationTest"),
            ..Default::default()
        };
        assert_ne!(RegisterClassW(&class), 0);
        data.hWnd = CreateWindowExW(
            0,
            class.lpszClassName,
            null(),
            0,
            0,
            0,
            0,
            0,
            HWND_MESSAGE,
            null_mut(),
            class.hInstance,
            null(),
        );
        assert!(!data.hWnd.is_null());
        data.hIcon = LoadIconW(null_mut(), IDI_APPLICATION);
        assert_ne!(Shell_NotifyIconW(NIM_ADD, &data), 0);
    }
    let _probe = Probe(data);
    pump(750);
    let catalog = vec![("app-test".into(), name.clone(), "demo.exe".into())];
    let item = (0..20)
        .find_map(|_| {
            pump(250);
            native(catalog.clone(), None)
                .inspect_err(|err| println!("provider {err}"))
                .ok()?
                .into_iter()
                .find(|e| e.name == name)
        })
        .expect("test item missing");
    // Match only the dedicated label and never invoke any other tray button.
    assert_eq!(item.app_id.as_deref(), Some("app-test"));
    let invoke = thread::spawn(move || native(catalog, Some((item, true))));
    while !invoke.is_finished() {
        pump(25);
    }
    invoke.join().unwrap().unwrap();
    pump(500);
    assert_ne!(
        RECEIVED.load(Ordering::Acquire),
        0,
        "Explorer did not route the activation"
    );
    if system::build_number() < 22000 {
        assert_eq!(
            RECEIVED.load(Ordering::Acquire) & 2,
            2,
            "no double-click callback"
        );
    }
}
