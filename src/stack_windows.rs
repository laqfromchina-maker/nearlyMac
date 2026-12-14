//! Read the desktop's top-to-bottom order without moving foreign windows.
//! A hidden, unowned HWND occupies each local pane's slot in that order.
use std::{
    collections::HashSet,
    ptr::{null, null_mut},
};
use windows_sys::{
    w,
    Win32::{
        Foundation::{HWND, LPARAM, RECT},
        Graphics::{
            Dwm::*,
            Gdi::{GetWindowRgnBox, NULLREGION},
        },
        UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::*},
    },
};

pub(crate) type Bounds = [i32; 4];

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Entry {
    App {
        hwnd: usize,
        rect: Bounds,
        radius: i32,
    },
    Marker(usize),
}

// Holding the raw HWND also makes Marker !Send and !Sync. DestroyWindow must
// run on the same UI thread that created the window.
pub(crate) struct Marker(HWND);

impl Marker {
    pub(crate) fn new() -> Option<Self> {
        // An owner would force all markers to follow the shell when it gains
        // focus. Never show the marker or allow it to receive keyboard focus.
        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                w!("Static"),
                null(),
                WS_POPUP,
                0,
                0,
                1,
                1,
                null_mut(),
                null_mut(),
                null_mut(),
                null(),
            )
        };
        (!hwnd.is_null()).then(|| Self(hwnd))
    }

    pub(crate) fn id(&self) -> usize {
        self.0 as usize
    }

    pub(crate) fn raise(&self) -> bool {
        unsafe {
            SetWindowPos(
                self.0,
                HWND_TOP,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            ) != 0
        }
    }
}

impl Drop for Marker {
    fn drop(&mut self) {
        unsafe {
            DestroyWindow(self.0);
        }
    }
}

fn intersects(r: RECT, [left, top, right, bottom]: Bounds) -> bool {
    r.left.max(left) < r.right.min(right) && r.top.max(top) < r.bottom.min(bottom)
}

fn local_rect(r: RECT, [x, y, ..]: Bounds) -> Bounds {
    // Keep off-screen corners off-screen when constructing the round region.
    [
        r.left.saturating_sub(x),
        r.top.saturating_sub(y),
        r.right.saturating_sub(x),
        r.bottom.saturating_sub(y),
    ]
}

fn app_class(class: &str, ex: u32) -> bool {
    // Owned dialogs may have a tool-window frame and their parent can be
    // disabled while they are open. Both still contribute visible pixels.
    if ex & WS_EX_TOOLWINDOW != 0 && class != "#32770" && ex & WS_EX_DLGMODALFRAME == 0 {
        return false;
    }
    !matches!(
        class,
        "" | "#32769"
            | "Progman"
            | "WorkerW"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "NotifyIconOverflowWindow"
            | "TopLevelWindowForOverflowXamlIsland"
            | "TaskListThumbnailWnd"
            | "MultitaskingViewFrame"
            | "SysShadow"
            | "tooltips_class32"
            | "IME"
            | "MSCTFIME UI"
    )
}

fn dwm_value(hwnd: HWND, attr: DWMWINDOWATTRIBUTE) -> Option<i32> {
    let mut value = 0i32;
    let hr = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            attr as u32,
            (&mut value as *mut i32).cast(),
            size_of::<i32>() as u32,
        )
    };
    (hr >= 0).then_some(value)
}

fn corner_radius(preference: Option<i32>, style: u32, dpi: u32) -> i32 {
    // Older versions of DWM do not expose the preference. Borderless popups
    // have no implicit frame to round unless the app explicitly requested it.
    let dip = match preference {
        Some(DWMWCP_ROUNDSMALL) => 4,
        Some(DWMWCP_ROUND) => 8,
        Some(DWMWCP_DEFAULT) if style & WS_CAPTION == WS_CAPTION || style & WS_THICKFRAME != 0 => 8,
        _ => 0,
    };
    (dip * dpi as i32 + 48) / 96
}

fn app(hwnd: HWND, extent: Bounds, dpi: u32) -> Option<Entry> {
    // Only query the window manager and DWM. A hung application must not
    // delay a drag while the shell waits for a title, icon, or other message.
    unsafe {
        let mut pid = 0;
        let mut info = WINDOWINFO {
            cbSize: size_of::<WINDOWINFO>() as u32,
            ..Default::default()
        };
        if IsWindowVisible(hwnd) == 0
            || GetWindowThreadProcessId(hwnd, &mut pid) == 0
            || pid == std::process::id()
            || GetWindowInfo(hwnd, &mut info) == 0
            || info.dwStyle & (WS_MINIMIZE | WS_CHILD) != 0
            || info.dwExStyle & (WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT) != 0
            || !intersects(info.rcWindow, extent)
        {
            return None;
        }
        let mut name = [0u16; 96];
        let n = GetClassNameW(hwnd, name.as_mut_ptr(), name.len() as i32);
        if n <= 0
            || !app_class(
                &String::from_utf16_lossy(&name[..n as usize]),
                info.dwExStyle,
            )
        {
            return None;
        }
        if info.dwExStyle & WS_EX_LAYERED != 0 {
            let (mut alpha, mut flags) = (0, 0);
            if GetLayeredWindowAttributes(hwnd, null_mut(), &mut alpha, &mut flags) != 0
                && flags & LWA_ALPHA != 0
                && alpha == 0
            {
                return None;
            }
        }
        if dwm_value(hwnd, DWMWA_CLOAKED).unwrap_or_default() != 0
            || GetWindowRgnBox(hwnd, &mut RECT::default()) == NULLREGION
        {
            return None;
        }
        // GetWindowRect includes the invisible resize margins. Cutting those
        // out as well would expose a strip of the original Windows desktop.
        let mut r = RECT::default();
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            (&mut r as *mut RECT).cast(),
            size_of::<RECT>() as u32,
        ) < 0
            || r.left >= r.right
            || r.top >= r.bottom
        {
            r = info.rcWindow;
        }
        if !intersects(r, extent) {
            return None;
        }
        let covers = r.left <= extent[0]
            && r.top <= extent[1]
            && r.right >= extent[2]
            && r.bottom >= extent[3];
        let radius = if info.dwStyle & WS_MAXIMIZE != 0 || covers {
            0
        } else {
            corner_radius(
                dwm_value(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE),
                info.dwStyle,
                dpi,
            )
        };
        Some(Entry::App {
            hwnd: hwnd as usize,
            rect: local_rect(r, extent),
            radius,
        })
    }
}

pub(crate) fn snapshot(base: HWND, extent: Bounds, markers: &HashSet<usize>) -> Vec<Entry> {
    struct Scan<'a> {
        base: HWND,
        shell: HWND,
        extent: Bounds,
        dpi: u32,
        markers: &'a HashSet<usize>,
        entries: Vec<Entry>,
    }
    unsafe extern "system" fn collect(hwnd: HWND, param: LPARAM) -> i32 {
        let scan = &mut *(param as *mut Scan<'_>);
        // Markers are deliberately hidden and belong to this process. Test
        // their identities before applying any visibility or process filters.
        if scan.markers.contains(&(hwnd as usize)) {
            scan.entries.push(Entry::Marker(hwnd as usize));
        } else if hwnd != scan.base && hwnd != scan.shell {
            if let Some(entry) = app(hwnd, scan.extent, scan.dpi) {
                scan.entries.push(entry);
            }
        }
        1
    }
    let mut scan = Scan {
        base,
        shell: unsafe { GetShellWindow() },
        extent,
        dpi: unsafe { GetDpiForWindow(base) }.max(96),
        markers,
        entries: Vec::with_capacity(markers.len() + 8),
    };
    // EnumWindows visits both sides of the host synchronously. The shell's
    // own position can change independently of the panes' order.
    unsafe {
        EnumWindows(Some(collect), (&mut scan as *mut Scan<'_>) as LPARAM);
    }
    scan.entries
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn taskbar_and_wallpaper_never_open_holes() {
        for name in [
            "WorkerW",
            "Progman",
            "Shell_TrayWnd",
            "Shell_SecondaryTrayWnd",
        ] {
            assert!(!app_class(name, WS_EX_APPWINDOW));
        }
        assert!(!app_class("Palette", WS_EX_TOOLWINDOW));
        assert!(app_class("#32770", WS_EX_TOOLWINDOW));
        assert!(app_class("ApplicationFrameWindow", 0));
        assert!(app_class("CabinetWClass", 0));
    }

    #[test]
    fn partial_overlap_preserves_original_corners() {
        let monitor = [-1920, -240, 0, 840];
        let mut frame = RECT {
            left: -1980,
            top: -150,
            right: -1100,
            bottom: 980,
        };
        assert!(intersects(frame, monitor));
        assert_eq!(local_rect(frame, monitor), [-60, 90, 820, 1220]);
        frame.right = -1920;
        assert!(!intersects(frame, monitor));
    }

    #[test]
    fn frame_radius_depends_on_dwm_and_desktop_scale() {
        assert_eq!(corner_radius(None, WS_CAPTION, 144), 0);
        assert_eq!(corner_radius(Some(DWMWCP_DONOTROUND), WS_CAPTION, 144), 0);
        assert_eq!(corner_radius(Some(DWMWCP_DEFAULT), WS_POPUP, 144), 0);
        assert_eq!(corner_radius(Some(DWMWCP_DEFAULT), WS_CAPTION, 144), 12);
        assert_eq!(corner_radius(Some(DWMWCP_ROUND), WS_POPUP, 120), 10);
        assert_eq!(corner_radius(Some(DWMWCP_ROUNDSMALL), WS_CAPTION, 144), 6);
    }
}
