//! Classic MSAA notification toolbars and Windows 11 XAML notification views.
//! All COM objects stay on the worker that found them, including activation.
use super::{button_entry, Catalog, Entry, BUSY, STALE, TIMEOUT};
use std::{
    ptr::{null, null_mut},
    time::Instant,
};
use windows::{
    core::Interface,
    Win32::{
        Foundation::HWND,
        System::{
            Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
            Variant::VARIANT,
        },
        UI::Accessibility::*,
    },
};
use windows_sys::{
    w,
    Win32::{Foundation::HWND as RawWindow, UI::WindowsAndMessaging::*},
};

enum Button {
    Classic(IAccessible, i32),
    Modern(IUIAutomationElement),
}

impl Button {
    fn entry(&self, catalog: &Catalog) -> Option<Entry> {
        let label = unsafe {
            match self {
                Self::Classic(bar, index) => bar.get_accName(&VARIANT::from(*index)).ok()?,
                Self::Modern(item) => item.CurrentName().ok()?,
            }
        };

        button_entry(&label, catalog)
    }

    fn invoke(
        &self,
        open_window: bool,
        start: Instant,
        expected: &Entry,
        catalog: &Catalog,
    ) -> Result<(), String> {
        unsafe {
            match self {
                Self::Classic(bar, index) => {
                    if open_window {
                        if let Some(point) = button_point(bar, *index) {
                            return point.open(|| {
                                button_point(bar, *index) == Some(point)
                                    && self.entry(catalog).as_ref() == Some(expected)
                                    && start.elapsed() < TIMEOUT
                            });
                        }
                    }
                    if start.elapsed() >= TIMEOUT || self.entry(catalog).as_ref() != Some(expected)
                    {
                        return Err(STALE.into());
                    }
                    bar.accDoDefaultAction(&VARIANT::from(*index))
                }
                Self::Modern(item) => {
                    if let Ok(invoke) =
                        item.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId)
                    {
                        invoke.Invoke()
                    } else {
                        item.GetCurrentPatternAs::<IUIAutomationLegacyIAccessiblePattern>(
                            UIA_LegacyIAccessiblePatternId,
                        )
                        .and_then(|legacy| legacy.DoDefaultAction())
                    }
                }
            }
        }
        .map_err(|_| "此应用不支持托盘默认操作".into())
    }
}

// Classic MSAA often requests a single click. Dispatch a double click only
// for known applications that need a main window. No global mouse input or
// cursor movement: coordinates are local to a verified Explorer toolbar.
#[derive(Clone, Copy, PartialEq)]
struct ToolbarPoint {
    hwnd: RawWindow,
    xy: isize,
    owner: u32,
}

fn double_click(
    mut matches: impl FnMut() -> bool,
    mut send: impl FnMut(u32, usize) -> bool,
) -> Result<(), String> {
    // Explorer's overflow toolbar needs the full button sequence. It may
    // reflow in response to the first click, so validate before both presses.
    if !matches() {
        return Err(STALE.into());
    }
    if !send(WM_MOUSEMOVE, 0) {
        return Err(BUSY.into());
    }
    for msg in [WM_LBUTTONDOWN, WM_LBUTTONDBLCLK] {
        if !matches() {
            // The first click may have successfully removed the icon.
            return if msg == WM_LBUTTONDBLCLK {
                Ok(())
            } else {
                Err(STALE.into())
            };
        }
        let down = send(msg, 1);
        // Even on a timeout always attempt to release a press.
        if !send(WM_LBUTTONUP, 0) || !down {
            return Err(BUSY.into());
        }
    }
    Ok(())
}

impl ToolbarPoint {
    fn open(self, matches: impl FnMut() -> bool) -> Result<(), String> {
        double_click(matches, |msg, key| {
            if pid(self.hwnd) != self.owner {
                return false;
            }
            unsafe {
                SendMessageTimeoutW(
                    self.hwnd,
                    msg,
                    key,
                    self.xy,
                    SMTO_ABORTIFHUNG | SMTO_BLOCK | SMTO_ERRORONEXIT,
                    100,
                    null_mut(),
                ) != 0
            }
        })
    }
}

fn button_point(bar: &IAccessible, index: i32) -> Option<ToolbarPoint> {
    use windows_sys::Win32::{
        Foundation::{POINT, RECT},
        Graphics::Gdi::ScreenToClient,
    };
    let mut hwnd = HWND::default();
    let (mut x, mut y, mut width, mut height) = (0, 0, 0, 0);
    unsafe {
        WindowFromAccessibleObject(bar, Some(&mut hwnd)).ok()?;
        let owner = pid(hwnd.0);
        if owner == 0 || owner != pid(GetShellWindow()) {
            return None;
        }
        let mut class = [0u16; 32];
        let n = GetClassNameW(hwnd.0, class.as_mut_ptr(), class.len() as i32);
        if !class[..n as usize]
            .iter()
            .copied()
            .eq("ToolbarWindow32".encode_utf16())
        {
            return None;
        }
        bar.accLocation(
            &mut x,
            &mut y,
            &mut width,
            &mut height,
            &VARIANT::from(index),
        )
        .ok()?;
        if width <= 0 || height <= 0 {
            return None;
        }
        let mut pt = POINT {
            x: x.checked_add(width / 2)?,
            y: y.checked_add(height / 2)?,
        };
        let target = i32::try_from(&bar.accHitTest(pt.x, pt.y).ok()?).ok()?;
        let mut bounds = RECT::default();
        if target != index
            || ScreenToClient(hwnd.0, &mut pt) == 0
            || GetClientRect(hwnd.0, &mut bounds) == 0
            || !(0..bounds.right.min(32768)).contains(&pt.x)
            || !(0..bounds.bottom.min(32768)).contains(&pt.y)
        {
            return None;
        }
        Some(ToolbarPoint {
            hwnd: hwnd.0,
            xy: pt.x as isize | ((pt.y as isize) << 16),
            owner,
        })
    }
}

fn pid(hwnd: RawWindow) -> u32 {
    let mut id = 0;
    if !hwnd.is_null() {
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut id);
        }
    }
    id
}

// Explorer can display a newly installed program in a temporary promotion
// toolbar before moving it into the regular strip or the hidden overflow.
// Stay inside TrayNotifyWnd and NotifyIconOverflowWindow, never the task list.
fn toolbars(root: RawWindow, owner: u32) -> Vec<IAccessible> {
    let mut result = Vec::new();
    unsafe {
        let notify = FindWindowExW(root, null_mut(), w!("TrayNotifyWnd"), null());
        let pager = if notify.is_null() {
            null_mut()
        } else {
            FindWindowExW(notify, null_mut(), w!("SysPager"), null())
        };
        let overflow = FindWindowW(w!("NotifyIconOverflowWindow"), null());
        for parent in [pager, notify, overflow] {
            if pid(parent) != owner {
                continue;
            }
            let mut bar = null_mut();
            for _ in 0..8 {
                bar = FindWindowExW(parent, bar, w!("ToolbarWindow32"), null());
                if bar.is_null() {
                    break;
                }
                if pid(bar) != owner {
                    continue;
                }
                let mut ptr = null_mut();
                if AccessibleObjectFromWindow(
                    HWND(bar),
                    OBJID_CLIENT as u32,
                    &IAccessible::IID,
                    &mut ptr,
                )
                .is_ok()
                    && !ptr.is_null()
                {
                    result.push(IAccessible::from_raw(ptr));
                }
            }
        }
    }
    result
}

// Exclude task list buttons, system controls and other Explorer UI. Only
// inspect the notification icon classes under Explorer's two tray roots.
fn xaml(
    root: RawWindow,
    owner: u32,
    start: Instant,
    items: &mut Vec<Button>,
) -> windows::core::Result<()> {
    unsafe {
        let api: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
        let view = api.CreatePropertyCondition(
            UIA_ClassNamePropertyId,
            &VARIANT::from("SystemTray.NotifyIconView"),
        )?;
        let icon = api.CreatePropertyCondition(
            UIA_ClassNamePropertyId,
            &VARIANT::from("SystemTray.IconView"),
        )?;
        let filter = api.CreateOrCondition(&view, &icon)?;
        for hwnd in [
            root,
            FindWindowW(w!("TopLevelWindowForOverflowXamlIsland"), null()),
        ] {
            if pid(hwnd) != owner || start.elapsed() >= TIMEOUT {
                continue;
            }
            let Ok(list) = api
                .ElementFromHandle(HWND(hwnd))
                .and_then(|r| r.FindAll(TreeScope_Descendants, &filter))
            else {
                continue;
            };
            for i in 0..list.Length()?.min(128) {
                if start.elapsed() >= TIMEOUT {
                    break;
                }
                let Ok(item) = list.GetElement(i) else {
                    continue;
                };
                if item.CurrentProcessId().ok() == Some(owner as i32) {
                    items.push(Button::Modern(item));
                }
            }
        }
        Ok(())
    }
}

pub(super) fn scan(
    catalog: &Catalog,
    activate: Option<(&Entry, bool)>,
    start: Instant,
) -> Result<Vec<Entry>, String> {
    // Explorer computes notification icon rectangles in physical pixels.
    // This is a disposable worker thread with no UI of its own.
    unsafe {
        use windows_sys::Win32::UI::HiDpi::*;
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
    let _com = crate::system::Apartment::new();
    let root = unsafe { FindWindowW(w!("Shell_TrayWnd"), null()) };
    let owner = pid(root);
    if owner == 0 || owner != pid(unsafe { GetShellWindow() }) {
        return Err(BUSY.into());
    }
    let mut buttons = Vec::new();
    for bar in toolbars(root, owner) {
        let count = unsafe { bar.accChildCount() }.unwrap_or_default().min(128);

        for index in 1..=count {
            buttons.push(Button::Classic(bar.clone(), index));
        }
    }
    if buttons.is_empty() || crate::system::build_number() >= 22000 {
        let _ = xaml(root, owner, start, &mut buttons);
    }
    let mut entries = Vec::new();
    for button in buttons {
        if start.elapsed() >= TIMEOUT {
            return Err(BUSY.into());
        }
        let Some(entry) = button.entry(catalog) else {
            continue;
        };
        if let Some((expected, window)) = activate {
            if expected.id != entry.id {
                continue;
            }
            // Re-read just before dispatch to reject a slot reused by another app.
            if !super::same_app(expected, &entry)
                || button.entry(catalog).as_ref() != Some(&entry)
                || pid(root) != owner
            {
                return Err(STALE.into());
            }
            if start.elapsed() >= TIMEOUT {
                return Err(BUSY.into());
            }
            button.invoke(window, start, expected, catalog)?;

            return Ok(Vec::new());
        }
        if !entries.iter().any(|item: &Entry| item.id == entry.id) {
            entries.push(entry);
        }
    }
    if activate.is_some() {
        Err(STALE.into())
    } else {
        Ok(entries)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stops_after_the_button_moves_and_always_releases_a_press() {
        let mut valid = [true, true, false].into_iter();
        let mut events = vec![];
        assert_eq!(
            double_click(
                || valid.next().unwrap(),
                |msg, _| {
                    events.push(msg);
                    true
                }
            ),
            Ok(())
        );
        assert_eq!(events, [WM_MOUSEMOVE, WM_LBUTTONDOWN, WM_LBUTTONUP]);
        events.clear();
        assert!(double_click(
            || true,
            |msg, _| {
                events.push(msg);
                msg != WM_LBUTTONDOWN
            }
        )
        .is_err());
        assert_eq!(events.last(), Some(&WM_LBUTTONUP));
        assert!(double_click(|| false, |_, _| panic!()).is_err());
    }
}
