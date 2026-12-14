//! Presentation-only native window effects. Windows owns the actual source
//! HWND, activation and minimized state. No application style is overwritten.
use crate::{
    system::{app_window, WindowKey},
    thumbnail::{self, Rect, Thumbnail},
    EventProxy, Message,
};
use serde_json::Value;
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
    ptr::null_mut,
    sync::{
        atomic::{AtomicU64, Ordering},
        LazyLock, Mutex,
    },
    time::{Duration, Instant},
};
use windows_sys::{
    w,
    Win32::{
        Foundation::{HWND, POINT, RECT},
        Graphics::{Dwm::*, Gdi::*},
        UI::{Accessibility::*, WindowsAndMessaging::*},
    },
};

thread_local! {static NOTIFIER:RefCell<Option<EventProxy>>=const{RefCell::new(None)};}
thread_local! {static GEOMETRY_PENDING:Cell<bool>=const{Cell::new(false)};}
static LAST_FRAMES: LazyLock<Mutex<HashMap<WindowKey, Rect>>> = LazyLock::new(Default::default);
static GENERATION: AtomicU64 = AtomicU64::new(0);

/// Delivered asynchronously on the registering thread. Do not query a foreign
/// application inside a callback; just request a fresh normal task-list diff.
unsafe extern "system" fn change(
    _: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    object: i32,
    child: i32,
    _: u32,
    _: u32,
) {
    if hwnd.is_null() || object != 0 || child != 0 {
        return;
    }
    let _ = NOTIFIER.try_with(|cell| {
        if let Ok(proxy) = cell.try_borrow() {
            if let Some(p) = proxy.as_ref() {
                if event >= EVENT_OBJECT_CREATE {
                    if event != EVENT_OBJECT_DESTROY && GetAncestor(hwnd, GA_ROOT) != hwnd {
                        return;
                    }
                    // Window moves are frequent. Never trigger icon enumeration
                    // or a WebView round trip just to refresh the host region.
                    GEOMETRY_PENDING.with(|pending| {
                        if !pending.replace(true) {
                            let _ = p.send_event(Message::LayoutChanged);
                        }
                    });
                } else {
                    let _ = p.send_event(Message::WindowsChanged);
                }
            }
        }
    });
}
pub(crate) struct Watch(Vec<HWINEVENTHOOK>);
impl Watch {
    pub fn acknowledge_layout() {
        GEOMETRY_PENDING.with(|pending| pending.set(false));
    }
    pub fn new(proxy: EventProxy) -> Self {
        NOTIFIER.with(|cell| *cell.borrow_mut() = Some(proxy));
        let hooks = [
            (EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND),
            (EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND),
            (EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE),
            (EVENT_OBJECT_DESTROY, EVENT_OBJECT_REORDER),
        ]
        .into_iter()
        .filter_map(|(lo, hi)| unsafe {
            let h = SetWinEventHook(
                lo,
                hi,
                null_mut(),
                Some(change),
                0,
                0,
                WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
            );
            (!h.is_null()).then_some(h)
        })
        .collect();
        Self(hooks)
    }
}
impl Drop for Watch {
    fn drop(&mut self) {
        for h in self.0.drain(..) {
            unsafe {
                UnhookWinEvent(h);
            }
        }
        let _ = NOTIFIER.try_with(|cell| cell.borrow_mut().take());
        cancel();
    }
}

fn frame(key: WindowKey) -> Option<Rect> {
    if !key.valid() {
        return None;
    }
    let hwnd = key.hwnd as HWND;
    let mut r = RECT::default();
    unsafe {
        if IsIconic(hwnd) != 0 {
            return None;
        }
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            (&mut r as *mut RECT).cast(),
            size_of::<RECT>() as u32,
        ) < 0
            && GetWindowRect(hwnd, &mut r) == 0
        {
            return None;
        }
    }
    (r.right - r.left >= 80 && r.bottom - r.top >= 50).then_some([r.left, r.top, r.right, r.bottom])
}
pub fn remember(keys: impl Iterator<Item = WindowKey>) {
    let mut frames = LAST_FRAMES.lock().unwrap_or_else(|e| e.into_inner());
    let keys = keys.collect::<Vec<_>>();
    frames.retain(|key, _| keys.contains(key));
    for key in keys {
        if let Some(r) = frame(key) {
            frames.insert(key, r);
        }
    }
}
fn restore_frame(key: WindowKey) -> Option<Rect> {
    if let Some(r) = frame(key) {
        return Some(r);
    }
    if let Some(r) = LAST_FRAMES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&key)
        .copied()
    {
        return Some(r);
    }
    let mut place = WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    if unsafe { GetWindowPlacement(key.hwnd as HWND, &mut place) } == 0 {
        return None;
    }
    let r = place.rcNormalPosition;
    Some([r.left, r.top, r.right, r.bottom])
}

pub(crate) fn cancel() {
    GENERATION.fetch_add(1, Ordering::Relaxed);
}
#[derive(Clone, Copy)]
pub(crate) struct Request {
    source: WindowKey,
    frame: Rect,
    monitor: Rect,
    x: f64,
    y: f64,
    throat: f64,
    open: bool,
    z_after: usize,
    serial: u64,
}
impl Request {
    pub fn parse(data: &Value, monitor: Rect, scale: f64, bar: HWND) -> Option<Self> {
        let id = data["id"].as_str()?;
        let source = app_window(id)?;
        let hwnd = source.hwnd as HWND;
        if !thumbnail::permitted(hwnd) {
            return None;
        }
        if data["before"] == true && unsafe { IsIconic(hwnd) } == 0 {
            return None;
        }
        let frame = restore_frame(source)?;
        let open = data["open"].as_bool()?;
        let [l, t, r, b] = monitor;
        let [x0, y0, x1, y1] = frame;
        if !(l..r).contains(&(x0 + (x1 - x0) / 2))
            || !(t..b).contains(&(y0 + (y1 - y0) / 2))
            || x1 - x0 < 80
            || y1 - y0 < 50
            || x1 - x0 > 2 * (r - l)
            || y1 - y0 > 2 * (b - t)
        {
            return None;
        }
        let anchor = &data["anchor"];
        let x = (f64::from(l) + anchor["x"].as_f64()? * scale).clamp(f64::from(l), f64::from(r));
        let size = anchor["size"].as_f64().unwrap_or(48.).clamp(20., 155.) * scale;
        let y = (f64::from(t) + anchor["y"].as_f64()? * scale + size * 0.13)
            .clamp(f64::from(b) - 220. * scale, f64::from(b - 1));
        if y < f64::from(y0 + 32) {
            return None;
        }
        let throat = (size * 0.33).clamp(9. * scale, 27. * scale);
        let serial = GENERATION.fetch_add(1, Ordering::Relaxed) + 1;
        Some(Self {
            source,
            frame,
            monitor,
            x,
            y,
            throat,
            open,
            z_after: bar as usize,
            serial,
        })
    }
    fn current(self) -> bool {
        self.serial == GENERATION.load(Ordering::Relaxed) && self.source.valid()
    }
    pub fn run(self) -> bool {
        if !self.current() {
            return false;
        }
        let [l, t, r, b] = self.monitor;
        let Some(host) = Surface::new(r - l, b - t) else {
            return false;
        };
        let Some(mut rows) = Rows::new(
            host.0,
            self.source.hwnd as HWND,
            self.frame[3] - self.frame[1],
        ) else {
            return false;
        };
        let mut visible = false;
        let start = Instant::now();
        let duration = if self.open { 0.337 } else { 0.395 };
        let mut msg = MSG::default();
        loop {
            unsafe {
                while PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) != 0 {
                    DispatchMessageW(&msg);
                }
            }
            if !self.current() {
                return false;
            }
            let tick = (start.elapsed().as_secs_f64() / duration).min(1.);
            if tick >= 1. {
                break;
            }
            let progress = if self.open { 1. - tick } else { tick };
            if !rows.render(&self, progress, host.0) {
                return false;
            }
            if !visible {
                // Always below our Dock. Never activate, move, hide or restyle
                // the source window in order to draw a transition.
                if unsafe {
                    SetWindowPos(
                        host.0,
                        self.z_after as HWND,
                        l,
                        t,
                        r - l,
                        b - t,
                        SWP_NOACTIVATE | SWP_SHOWWINDOW,
                    )
                } == 0
                {
                    return false;
                }
                visible = true;
            }
            let at = Instant::now();
            if unsafe { DwmFlush() } < 0 {
                return false;
            }
            // Remote desktops may report immediate flush completion.
            if let Some(wait) = Duration::from_millis(6).checked_sub(at.elapsed()) {
                std::thread::sleep(wait);
            }
        }
        visible
    }
}

struct Surface(HWND);
impl Surface {
    fn new(w: i32, h: i32) -> Option<Self> {
        unsafe {
            let hwnd = CreateWindowExW(
                WS_EX_LAYERED
                    | WS_EX_TRANSPARENT
                    | WS_EX_TOOLWINDOW
                    | WS_EX_NOACTIVATE
                    | WS_EX_TOPMOST,
                w!("Static"),
                std::ptr::null(),
                WS_POPUP,
                0,
                0,
                w,
                h,
                null_mut(),
                null_mut(),
                null_mut(),
                std::ptr::null(),
            );
            if hwnd.is_null() {
                return None;
            }
            let surface = Self(hwnd);
            if SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA) == 0 {
                return None;
            }
            Some(surface)
        }
    }
}
impl Drop for Surface {
    fn drop(&mut self) {
        unsafe {
            DestroyWindow(self.0);
        }
    }
}

fn smooth(t: f64) -> f64 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}
struct Channel {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
    depth: f64,
    x: f64,
    throat: f64,
    turn: f64,
    lead: f64,
    join: f64,
    compression: f64,
}
impl Channel {
    fn new(r: &Request, p: f64) -> Self {
        let [l, t, x, b] = r.frame;
        let height = f64::from(b - t);
        let depth = r.y - f64::from(t);
        Self {
            left: f64::from(l - r.monitor[0]),
            top: f64::from(t - r.monitor[1]),
            width: f64::from(x - l),
            height,
            depth,
            x: r.x - f64::from(r.monitor[0]),
            throat: r.throat,
            turn: (0.49 * height / depth).clamp(0.22, 0.485),
            lead: p * p * (2. - p),
            join: smooth(p / 0.285),
            compression: 0.09 * smooth((p - 0.12) / 0.33),
        }
    }
    fn edges(&self, s: f64) -> [i32; 2] {
        let z = ((s - self.turn) / (0.868 - self.turn)).clamp(0., 1.);
        let bend = self.join * z * z * z * (z * (z * 6. - 15.) + 10.);
        let l = self.left + (self.x - self.throat / 2. - self.left) * bend;
        let w = self.width + (self.throat - self.width) * bend;
        [l.round() as i32, (l + w).round() as i32]
    }
    fn uv(&self, s: f64) -> f64 {
        let travel =
            |q: f64| q + self.compression * smooth((q - self.turn - 0.14) / (0.86 - self.turn));
        (travel(s) - travel(self.lead)) * self.depth / self.height
    }
    fn bottom(&self) -> f64 {
        let mut b = 1. + (self.height - self.depth).max(0.) * (1. - self.join) / self.depth;
        if self.uv(b) > 1. {
            let mut a = self.lead;
            for _ in 0..15 {
                let mid = (a + b) * 0.5;
                if self.uv(mid) > 1. {
                    b = mid
                } else {
                    a = mid
                }
            }
        }
        b
    }
}
struct Rows {
    slices: Vec<Thumbnail>, // DWM-owned source content, no CPU-side copies
    shape: Vec<POINT>,
}
impl Rows {
    fn new(dst: HWND, src: HWND, height: i32) -> Option<Self> {
        let desired = (height / 7).clamp(56, 180) as usize;
        let mut slices = Vec::with_capacity(desired);
        for _ in 0..desired {
            let Some(thumb) = Thumbnail::register(dst, src) else {
                break;
            };
            slices.push(thumb);
        }
        if slices.len() < 12 {
            return None;
        }
        Some(Self {
            slices,
            shape: Vec::with_capacity(desired * 4),
        })
    }
    fn render(&mut self, r: &Request, p: f64, hwnd: HWND) -> bool {
        let channel = Channel::new(r, p);
        let [w, h] = self.slices[0].size;
        let bottom = channel.bottom();
        let span = (bottom - channel.lead) * channel.depth;
        let n = self.slices.len().min((span / 3.).ceil().max(1.) as usize);
        let at = |i: usize| {
            let s = channel.lead + (bottom - channel.lead) * i as f64 / n as f64;
            let y = (channel.top + s * channel.depth).round() as i32;
            let v = (channel.uv(s).clamp(0., 1.) * f64::from(h)).round() as i32;
            (s, y, v)
        };
        self.shape.clear();
        let opacity = (255. * (1. - smooth((p - 0.955) / 0.045))).round() as u8;
        let mut j = 0;
        for i in 0..n {
            let (s0, y0, v0) = at(i);
            let (s1, y1, v1) = at(i + 1);
            if y1 <= y0 || v0 >= h {
                continue;
            }
            let [l0, r0] = channel.edges(s0);
            let [l1, r1] = channel.edges(s1);
            let target = [l0.min(l1), y0, r0.max(r1), y1];
            let source = [0, v0, w, v1.max(v0 + 1).min(h)];
            if !self.slices[j].show(target, Some(source), 255) {
                return false;
            }
            j += 1;
            self.shape.push(POINT { x: l0, y: y0 });
            self.shape.push(POINT { x: r0, y: y0 });
            if i + 1 == n {
                self.shape.push(POINT { x: l1, y: y1 });
                self.shape.push(POINT { x: r1, y: y1 });
            }
        }
        for item in &mut self.slices[j..] {
            item.hide();
        }
        if j == 0 {
            return true;
        }
        let outline = self
            .shape
            .iter()
            .step_by(2)
            .chain(self.shape.iter().skip(1).step_by(2).rev())
            .copied()
            .collect::<Vec<_>>();
        unsafe {
            let region = CreatePolygonRgn(outline.as_ptr(), outline.len() as i32, WINDING);
            if region.is_null() {
                return false;
            }
            if SetWindowRgn(hwnd, region, 0) == 0 {
                DeleteObject(region);
                return false;
            }
            SetLayeredWindowAttributes(hwnd, 0, opacity, LWA_ALPHA) != 0
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn request() -> Request {
        Request {
            source: WindowKey { hwnd: 0, pid: 0 },
            frame: [115, 40, 975, 610],
            monitor: [0, 0, 1440, 900],
            x: 892.,
            y: 853.,
            throat: 18.,
            open: false,
            z_after: 0,
            serial: 0,
        }
    }
    #[test]
    fn native_funnel_has_fixed_walls_and_a_flat_neck() {
        let r = request();
        let initial = Channel::new(&r, 0.);
        assert_eq!(initial.edges(0.7), [115, 975]);
        let a = Channel::new(&r, 0.31);
        let b = Channel::new(&r, 0.68);
        assert_eq!(a.edges(0.01), [115, 975]);
        assert_eq!(a.edges(0.87), [883, 901]);
        assert_eq!(a.edges(1.), [883, 901]);
        assert_eq!(a.edges(0.63), b.edges(0.63));
        assert!(a.uv(0.63) > b.uv(0.63));
    }
    #[test]
    fn native_funnel_preserves_order_at_each_scale() {
        for scale in [1., 1.25, 1.5, 2., 2.5] {
            let mut r = request();
            r.frame = r.frame.map(|v| (v as f64 * scale) as i32);
            r.x *= scale;
            r.y *= scale;
            for step in 0..100 {
                let c = Channel::new(&r, f64::from(step) / 100.);
                assert!(c.bottom() > c.lead);
                let mut last = -1.;
                for i in 0..101 {
                    let s = c.lead + (c.bottom() - c.lead) * f64::from(i) / 100.;
                    let [l, r] = c.edges(s);
                    assert!(l < r && c.uv(s) > last);
                    last = c.uv(s);
                }
            }
        }
    }
    #[test]
    #[ignore = "requires Windows Desktop Window Manager"]
    fn dwm_registered_rows_are_released() {
        unsafe {
            let source = CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                w!("Static"),
                w!("nearlyMac DWM fixture"),
                WS_POPUP,
                -12000,
                -12000,
                860,
                570,
                null_mut(),
                null_mut(),
                null_mut(),
                std::ptr::null(),
            );
            assert!(!source.is_null());
            let _guard = Surface(source);
            ShowWindow(source, SW_SHOWNOACTIVATE);
            DwmFlush();
            let dest = Surface::new(1440, 900).unwrap();
            let style = GetWindowLongW(dest.0, GWL_EXSTYLE) as u32;
            assert_eq!(
                style & (WS_EX_TRANSPARENT | WS_EX_NOACTIVATE),
                WS_EX_TRANSPARENT | WS_EX_NOACTIVATE
            );
            for _ in 0..2 {
                let mut rows = Rows::new(dest.0, source, 570).expect("DWM thumbnail registration");
                println!(
                    "DWM {:?}, {} native strips",
                    rows.slices[0].size,
                    rows.slices.len()
                );
                for p in [0., 0.24, 0.4, 0.61, 0.875, 0.98] {
                    assert!(rows.render(&request(), p, dest.0));
                }
                let handle = rows.slices[0].id_for_test();
                drop(rows);
                let mut size = windows_sys::Win32::Foundation::SIZE::default();
                assert!(DwmQueryThumbnailSourceSize(handle, &mut size) < 0);
            }
        }
    }
}
