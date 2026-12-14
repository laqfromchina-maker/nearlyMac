//! Software dimming independent of the physical backlight.
//! The UI thread owns a single layered window spanning the virtual desktop.
//! No display settings, gamma ramps or monitor state are modified.

use std::{
    io,
    ptr::{null, null_mut},
    sync::OnceLock,
};
use windows_sys::{
    core::PCWSTR,
    w,
    Win32::{
        Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, RECT, WPARAM},
        Graphics::Gdi::{GetStockObject, BLACK_BRUSH},
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::*,
    },
};

const CLASS: PCWSTR = w!("nearlyMac.SoftwareDimmer");
const STYLE: u32 =
    WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST;

fn opacity(level: u8) -> u8 {
    // At maximum dimming, 90/255 (35.3%) of the underlying image remains.
    ((u16::from(100u8.saturating_sub(level)) * 165 + 50) / 100) as u8
}

unsafe extern "system" fn window_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match message {
        // WS_EX_TRANSPARENT on a layered window also passes hits through to
        // windows belonging to other threads.
        WM_NCHITTEST => HTTRANSPARENT as LRESULT,
        WM_MOUSEACTIVATE => MA_NOACTIVATE as LRESULT,
        WM_CLOSE => 0, // Its owner destroys it on reset or exit.
        _ => unsafe { DefWindowProcW(hwnd, message, wparam, lparam) },
    }
}

fn create_window() -> io::Result<HWND> {
    static REGISTERED: OnceLock<Result<(), io::Error>> = OnceLock::new();
    unsafe {
        let instance: HINSTANCE = GetModuleHandleW(null());
        if instance.is_null() {
            return Err(io::Error::last_os_error());
        }
        let registration = REGISTERED.get_or_init(|| {
            let class = WNDCLASSW {
                lpfnWndProc: Some(window_proc),
                hInstance: instance,
                hbrBackground: GetStockObject(BLACK_BRUSH),
                lpszClassName: CLASS,
                ..Default::default()
            };
            if RegisterClassW(&class) == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
        if let Err(e) = registration {
            return Err(io::Error::other(e.to_string()));
        }
        // Start hidden. Set the capped alpha before exposing a single pixel.
        let hwnd = CreateWindowExW(
            STYLE,
            CLASS,
            null(),
            WS_POPUP | WS_DISABLED,
            0,
            0,
            0,
            0,
            null_mut(),
            null_mut(),
            instance,
            null(),
        );
        if hwnd.is_null() {
            return Err(io::Error::last_os_error());
        }
        Ok(hwnd)
    }
}

fn position(hwnd: HWND) -> io::Result<()> {
    unsafe {
        // Virtual-screen origins can be negative for displays above or to
        // the left of the primary display. Include taskbars on every screen.
        let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let w = GetSystemMetrics(SM_CXVIRTUALSCREEN);
        let h = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        if w <= 0 || h <= 0 {
            return Err(io::Error::other("无法获取显示器范围"));
        }
        let mut r = RECT::default();
        let same = GetWindowRect(hwnd, &mut r) != 0
            && (r.left, r.top, r.right - r.left, r.bottom - r.top) == (x, y, w, h);
        let mut flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_SHOWWINDOW;
        if same {
            if IsWindowVisible(hwnd) != 0 && GetWindow(hwnd, GW_HWNDPREV).is_null() {
                return Ok(());
            }
            flags |= SWP_NOMOVE | SWP_NOSIZE;
        }
        if SetWindowPos(hwnd, HWND_TOPMOST, x, y, w, h, flags) == 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

pub struct Dimmer {
    hwnd: HWND,
    level: u8,
}

impl Dimmer {
    pub fn new() -> Self {
        Self {
            hwnd: null_mut(),
            level: 100,
        }
    }

    pub fn level(&self) -> u8 {
        self.level
    }

    pub fn set(&mut self, level: u8) -> Result<(), String> {
        let level = level.min(100);
        if level == 100 {
            return self.release().map_err(|e| format!("无法关闭软件调光。{e}"));
        }
        if self.hwnd.is_null() {
            self.hwnd = create_window().map_err(|e| format!("无法创建软件调光窗口。{e}"))?;
        }
        let result = position_with_alpha(self.hwnd, opacity(level));
        if let Err(e) = result {
            let _ = self.release();
            return Err(format!("无法启用软件调光。{e}"));
        }
        self.level = level;
        Ok(())
    }

    /// Call from the UI thread once per second to follow display changes.
    pub fn update(&mut self) -> Result<(), String> {
        if !self.hwnd.is_null() {
            position(self.hwnd).map_err(|e| format!("无法更新软件调光窗口。{e}"))?;
        }
        Ok(())
    }

    fn release(&mut self) -> io::Result<()> {
        if !self.hwnd.is_null() {
            if unsafe { DestroyWindow(self.hwnd) } == 0 {
                return Err(io::Error::last_os_error());
            }
            self.hwnd = null_mut();
        }
        self.level = 100;
        Ok(())
    }
}

fn position_with_alpha(hwnd: HWND, alpha: u8) -> io::Result<()> {
    if unsafe { SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA) } == 0 {
        return Err(io::Error::last_os_error());
    }
    position(hwnd)
}

impl Drop for Dimmer {
    fn drop(&mut self) {
        let _ = self.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opacity_is_bounded_and_monotonic() {
        assert_eq!(opacity(0), 165);
        assert_eq!(opacity(50), 83);
        assert_eq!(opacity(100), 0);
        for n in 0..=u8::MAX {
            assert!(u16::from(255 - opacity(n)) * 100 >= 35 * 255);
            assert!(opacity(n) <= opacity(n.saturating_sub(1)));
        }
    }

    #[test]
    #[ignore = "briefly displays a nearly transparent layer across the Windows desktop"]
    fn software_layer_spans_desktop_and_can_be_reset() {
        let mut dimmer = Dimmer::new();
        dimmer.set(99).unwrap();
        let hwnd = dimmer.hwnd;
        let mut rect = RECT::default();
        let mut alpha = 0u8;
        let mut flags = 0u32;
        dimmer.update().unwrap();
        unsafe {
            assert_ne!(IsWindowVisible(hwnd), 0);
            assert_ne!(GetWindowRect(hwnd, &mut rect), 0);
            assert_eq!(
                (
                    rect.left,
                    rect.top,
                    rect.right - rect.left,
                    rect.bottom - rect.top
                ),
                (
                    GetSystemMetrics(SM_XVIRTUALSCREEN),
                    GetSystemMetrics(SM_YVIRTUALSCREEN),
                    GetSystemMetrics(SM_CXVIRTUALSCREEN),
                    GetSystemMetrics(SM_CYVIRTUALSCREEN),
                )
            );
            assert_ne!(
                GetLayeredWindowAttributes(hwnd, null_mut(), &mut alpha, &mut flags),
                0
            );
        }
        assert_eq!((alpha, flags), (opacity(99), LWA_ALPHA));
        dimmer.set(100).unwrap();
        assert_eq!(unsafe { IsWindow(hwnd) }, 0);
        assert_eq!(dimmer.level(), 100);
    }

    #[test]
    fn disabled_by_default_and_noninteractive() {
        let dimmer = Dimmer::new();
        assert_eq!(dimmer.level(), 100);
        assert!(dimmer.hwnd.is_null());
        assert_eq!(STYLE & WS_EX_APPWINDOW, 0);
        for flag in [
            WS_EX_LAYERED,
            WS_EX_TRANSPARENT,
            WS_EX_NOACTIVATE,
            WS_EX_TOOLWINDOW,
            WS_EX_TOPMOST,
        ] {
            assert_eq!(STYLE & flag, flag);
        }
    }
}
