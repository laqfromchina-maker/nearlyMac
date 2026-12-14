//! A single WebView owns the HTML desktop. Hidden HWNDs give its panes independent
//! places in Windows' Z order. Only our own host is clipped. Pixels removed from
//! it (including hit tests) belong to the real windows beneath, never to copies.
use crate::stack_windows::{snapshot, Bounds, Entry, Marker};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    ptr::null_mut,
};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::*,
    UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowRect, IsIconic, SetForegroundWindow},
};

#[derive(Clone, Debug, PartialEq, Eq)]
enum Shape {
    Box(Bounds, i32),
    Polygon(Vec<[i32; 2]>),
}

impl Shape {
    fn parse(v: &Value, scale: f64, limits: Bounds) -> Option<Self> {
        let box_px = crate::edges::css_rect(v, scale, limits)?;
        if let Some(poly) = v.get("polygon") {
            let points = poly.as_array()?;
            if !(3..=96).contains(&points.len()) {
                return None;
            }
            let to_px =
                |x: &Value| Some((x.as_f64()? * scale).round().clamp(-65536., 65536.) as i32);
            let mut path = Vec::with_capacity(points.len());
            for p in points {
                path.push([to_px(&p[0])?, to_px(&p[1])?]);
            }
            return Some(Self::Polygon(path));
        }
        let r = (v["radius"].as_f64().unwrap_or_default() * scale).round() as i32;
        Some(Self::Box(
            box_px,
            r.clamp(0, ((box_px[2] - box_px[0]).min(box_px[3] - box_px[1])) / 2),
        ))
    }

    fn region(&self) -> Option<Region> {
        let raw = unsafe {
            match self {
                Self::Box([l, t, r, b], 0) => CreateRectRgn(*l, *t, *r, *b),
                Self::Box([l, t, r, b], radius) => CreateRoundRectRgn(
                    *l,
                    *t,
                    r.saturating_add(1),
                    b.saturating_add(1),
                    2 * radius,
                    2 * radius,
                ),
                Self::Polygon(path) => {
                    let points = path
                        .iter()
                        .map(|[x, y]| POINT { x: *x, y: *y })
                        .collect::<Vec<_>>();
                    CreatePolygonRgn(points.as_ptr(), points.len() as i32, WINDING)
                }
            }
        };
        (!raw.is_null()).then_some(Region(raw))
    }
}

struct Region(HRGN);
impl Drop for Region {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                DeleteObject(self.0);
            }
        }
    }
}

#[derive(Default, PartialEq)]
struct Layout {
    panes: HashMap<usize, Shape>,
    overlays: Vec<Shape>,
    cover: bool,
}

impl Layout {
    // Paint from the desktop upwards. Adding back only the pane before the
    // next subtraction is what permits e.g. Settings > Notepad > Finder > Edge.
    fn compose(&self, limits: Bounds, order: &[Entry]) -> Option<Region> {
        let surface = Shape::Box(limits, 0).region()?;
        let combine = |shape: &Shape, op| {
            let part = shape.region()?;
            (unsafe { CombineRgn(surface.0, surface.0, part.0, op) } != RGN_ERROR).then_some(())
        };
        let mut clipped = false;
        for layer in order.iter().rev() {
            match layer {
                Entry::App { rect, radius, .. } => {
                    combine(&Shape::Box(*rect, *radius), RGN_DIFF)?;
                    clipped = true;
                }
                Entry::Marker(key) if clipped => {
                    if let Some(shape) = self.panes.get(key) {
                        combine(shape, RGN_OR)?;
                    }
                }
                _ => {}
            }
        }
        for shape in &self.overlays {
            combine(shape, RGN_OR)?;
        }
        Some(surface)
    }
    fn top<'a>(&self, order: &'a [Entry]) -> Option<&'a Entry> {
        order.iter().find(|e| match e {
            Entry::Marker(k) => self.panes.contains_key(k),
            Entry::App { .. } => true,
        })
    }
}

pub(crate) struct Layers {
    base: HWND,
    slots: HashMap<String, Marker>,
    extent: Bounds,
    order: Vec<Entry>,
    layout: Layout,
    peek: bool,
    clipped: bool,
    dirty: bool,
    // Only handed off when a formerly frontmost local pane is actually gone.
    retiring: Option<usize>,
}

impl Layers {
    pub fn new(base: HWND) -> Self {
        let mut layers = Self {
            base,
            slots: HashMap::new(),
            extent: [0; 4],
            order: Vec::new(),
            layout: Layout::default(),
            peek: false,
            clipped: false,
            dirty: false,
            retiring: None,
        };
        // Preserve Windows applications even during the first WebView load.
        layers.refresh();
        layers
    }
    fn limits(&self) -> Bounds {
        let [x, y, r, b] = self.extent;
        [0, 0, r - x, b - y]
    }
    fn reset(&mut self) {
        if self.clipped && unsafe { SetWindowRgn(self.base, null_mut(), 1) } != 0 {
            self.clipped = false;
        }
    }
    fn paint(&mut self) {
        if !self.dirty {
            return;
        }
        self.dirty = false;
        if self.peek
            || self.layout.cover
            || !self
                .order
                .iter()
                .any(|entry| matches!(entry, Entry::App { .. }))
        {
            self.reset();
            return;
        }
        let Some(region) = self.layout.compose(self.limits(), &self.order) else {
            // Never leave an unclickable stale hole on allocation failure.
            self.reset();
            self.dirty = true;
            return;
        };
        unsafe {
            // Avoid invalidating a full 4K surface for a change entirely behind
            // an opaque pane or a drag in an already visible part of the desktop.
            if self.clipped {
                if let Some(previous) = Shape::Box([0; 4], 0).region() {
                    if GetWindowRgn(self.base, previous.0) != RGN_ERROR
                        && EqualRgn(region.0, previous.0) != 0
                    {
                        return;
                    }
                }
            }
            if SetWindowRgn(self.base, region.0, 1) != 0 {
                std::mem::forget(region); // owned by Windows on success
                self.clipped = true;
            } else {
                self.reset();
                self.dirty = true;
            }
        }
    }
    fn scan(&mut self) {
        let mut rect = RECT::default();
        if unsafe { GetWindowRect(self.base, &mut rect) } == 0 {
            return;
        }
        let extent = [rect.left, rect.top, rect.right, rect.bottom];
        if extent[2] <= extent[0] || extent[3] <= extent[1] {
            return;
        }
        let slots = self.slots.values().map(Marker::id).collect();
        let next = snapshot(self.base, extent, &slots);
        self.dirty |= self.extent != extent || self.order != next;
        self.extent = extent;
        self.order = next;
        let fg = unsafe { GetForegroundWindow() };
        if self.peek && !fg.is_null() && fg != self.base {
            self.peek = false;
            self.dirty = true;
        }
        if fg != self.base {
            self.retiring = None;
        }
    }
    pub fn refresh(&mut self) {
        if unsafe { IsIconic(self.base) } != 0 {
            return;
        }
        self.scan();
        self.paint();
    }
    pub fn update(&mut self, data: &Value, scale: f64) {
        if !scale.is_finite() || scale <= 0. {
            return;
        }
        let (Some(alive), Some(panes), Some(overlays)) = (
            data["alive"].as_array(),
            data["panes"].as_array(),
            data["overlays"].as_array(),
        ) else {
            return;
        };
        if alive.len() + panes.len() > 512 || overlays.len() > 32 {
            return;
        }
        let ids = alive
            .iter()
            .filter_map(Value::as_str)
            .chain(panes.iter().filter_map(|v| v["id"].as_str()))
            .filter(|id| !id.is_empty() && id.len() <= 128)
            .collect::<HashSet<_>>();
        let mut rescan = self.slots.len() != ids.len() || data["resize"] == true;
        // Close without animation removes its slot in this very same packet.
        // Record the previous owner before we retire the HWND.
        if let Some(slot) = data["retire"].as_str().and_then(|id| self.slots.get(id)) {
            if self.layout.top(&self.order) == Some(&Entry::Marker(slot.id())) {
                self.retiring = Some(slot.id());
            }
        }
        self.slots.retain(|id, _| ids.contains(id.as_str()));
        for id in alive
            .iter()
            .filter_map(Value::as_str)
            .chain(panes.iter().filter_map(|v| v["id"].as_str()))
        {
            if ids.contains(id) && !self.slots.contains_key(id) {
                if let Some(marker) = Marker::new() {
                    self.slots.insert(id.to_owned(), marker);
                    rescan = true;
                }
            }
        }
        if let Some(slot) = data["raise"].as_str().and_then(|id| self.slots.get(id)) {
            self.dirty |= self.peek;
            self.peek = false;
            self.retiring = None;
            slot.raise();
            rescan = true;
        } else if data["peek"] == true {
            self.peek = true;
            self.dirty = true;
            self.retiring = None;
        }
        let minimized = unsafe { IsIconic(self.base) } != 0;
        if rescan && !minimized {
            self.scan();
        }
        let limits = self.limits();
        let next = Layout {
            panes: panes
                .iter()
                .filter_map(|pane| {
                    let key = self.slots.get(pane["id"].as_str()?)?.id();
                    Some((key, Shape::parse(pane, scale, limits)?))
                })
                .collect(),
            overlays: overlays
                .iter()
                .filter_map(|v| Shape::parse(v, scale, limits))
                .collect(),
            cover: data["cover"] == true,
        };
        self.dirty |= next != self.layout;
        self.layout = next;
        // JS may dismiss a popup after SW_MINIMIZE. Keep that state without
        // measuring against Windows' temporary off-screen iconic rectangle.
        if minimized {
            self.retiring = None;
            self.dirty = true;
            return;
        }
        self.paint();
        if self
            .retiring
            .is_some_and(|key| !self.layout.panes.contains_key(&key))
        {
            self.retiring = None;
            // The next window in the combined stack may belong to Windows.
            // Re-check the live HWND before yielding keyboard focus.
            self.refresh();
            if !self.peek && !self.layout.cover && unsafe { GetForegroundWindow() } == self.base {
                if let Some(Entry::App { hwnd, .. }) = self.layout.top(&self.order) {
                    unsafe {
                        SetForegroundWindow(*hwnd as HWND);
                    }
                }
            }
        }
    }
    pub fn native_in_front(&self) -> bool {
        !self.peek
            && !self.layout.cover
            && matches!(self.layout.top(&self.order), Some(Entry::App { .. }))
    }
    /// Preserve the same ordering in the switcher. Never send a reusable
    /// bare HWND to the WebView, only the existing task-list keys.
    pub fn switch_order(&self) -> Vec<String> {
        let names = self
            .slots
            .iter()
            .map(|(name, marker)| (marker.id(), name))
            .collect::<HashMap<_, _>>();
        self.order
            .iter()
            .filter_map(|e| match e {
                Entry::Marker(key) if self.layout.panes.contains_key(key) => {
                    names.get(key).map(|name| name.to_string())
                }
                Entry::App { hwnd, .. } => {
                    let mut pid = 0;
                    unsafe {
                        windows_sys::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(
                            *hwnd as HWND,
                            &mut pid,
                        );
                    }
                    (pid != 0).then(|| crate::system::WindowKey { hwnd: *hwnd, pid }.id())
                }
                _ => None,
            })
            .collect()
    }
    pub fn menu_gaps(&self, top: i32) -> Vec<Bounds> {
        if self.peek || self.layout.cover {
            return Vec::new();
        }
        self.order
            .iter()
            .filter_map(|layer| match layer {
                Entry::App {
                    rect: [l, t, r, b], ..
                } if *t < top && *b > 0 => Some([*l, (*t).max(0), *r, (*b).min(top)]),
                _ => None,
            })
            .collect()
    }
}

#[cfg(test)]
mod tests;
