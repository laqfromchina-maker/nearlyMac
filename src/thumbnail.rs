//! DWM visual references for Stage Manager and native window transitions.
//! No bitmap readback, file, network or injection. A source must still be a
//! regular top-level application window when the relationship is created.
use windows_sys::Win32::{
    Foundation::{HWND, RECT, SIZE},
    Graphics::Dwm::*,
    UI::WindowsAndMessaging::*,
};

pub(crate) type Rect = [i32; 4];
pub(crate) fn rect([left, top, right, bottom]: Rect) -> RECT {
    RECT {
        left,
        top,
        right,
        bottom,
    }
}

pub(crate) fn permitted(src: HWND) -> bool {
    unsafe {
        let mut affinity = 0;
        !src.is_null()
            && IsWindow(src) != 0
            && IsWindowVisible(src) != 0
            && GetAncestor(src, GA_ROOT) == src
            && (GetWindowDisplayAffinity(src, &mut affinity) == 0 || affinity == WDA_NONE)
    }
}

pub(crate) struct Thumbnail {
    id: isize,
    pub size: [i32; 2],
    visible: bool,
}
impl Thumbnail {
    #[cfg(test)]
    pub fn id_for_test(&self) -> isize {
        self.id
    }
    pub fn register(dest: HWND, src: HWND) -> Option<Self> {
        if !permitted(src) || src == dest {
            return None;
        }
        let mut handle = 0;
        let mut size = SIZE::default();
        unsafe {
            if DwmRegisterThumbnail(dest, src, &mut handle) < 0 || handle == 0 {
                return None;
            }
            let mut item = Self {
                id: handle,
                size: [0, 0],
                visible: false,
            };
            if DwmQueryThumbnailSourceSize(handle, &mut size) < 0 || size.cx <= 1 || size.cy <= 1 {
                return None;
            }
            item.size = [size.cx, size.cy];
            Some(item)
        }
    }

    pub fn show(&mut self, to: Rect, from: Option<Rect>, opacity: u8) -> bool {
        if to[0] >= to[2] || to[1] >= to[3] {
            self.hide();
            return true;
        }
        let props = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION
                | DWM_TNP_VISIBLE
                | DWM_TNP_OPACITY
                | DWM_TNP_SOURCECLIENTAREAONLY
                | if from.is_some() {
                    DWM_TNP_RECTSOURCE
                } else {
                    0
                },
            rcDestination: rect(to),
            rcSource: rect(from.unwrap_or_default()),
            opacity,
            fVisible: 1,
            fSourceClientAreaOnly: 0,
        };
        let success = unsafe { DwmUpdateThumbnailProperties(self.id, &props) >= 0 };
        self.visible |= success;
        success
    }
    pub fn hide(&mut self) {
        if !self.visible {
            return;
        }
        let props = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_VISIBLE,
            fVisible: 0,
            ..Default::default()
        };
        unsafe {
            DwmUpdateThumbnailProperties(self.id, &props);
        }
        self.visible = false;
    }
}
impl Drop for Thumbnail {
    fn drop(&mut self) {
        unsafe {
            DwmUnregisterThumbnail(self.id);
        }
    }
}
