//! A temporary top AppBar and a floating, clipped companion window.
//! Explorer keeps ownership of the taskbar and notification area throughout.
use super::{asset, EventProxy, Message};
use serde_json::{json, Value};
use std::{
    ptr::{null, null_mut},
    time::{Duration, Instant},
};
use tao::{
    event_loop::EventLoop,
    platform::windows::{WindowBuilderExtWindows, WindowExtWindows},
    window::{Window, WindowBuilder},
};
use windows_sys::{
    w,
    Win32::{
        Foundation::{HWND, POINT, RECT},
        Graphics::{
            Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS},
            Gdi::*,
        },
        UI::{Shell::*, WindowsAndMessaging::*},
    },
};
use wry::{NewWindowResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows};

// All clipping coordinates are in physical pixels local to the overlay HWND.
type Bounds = [i32; 4];

fn intersection(a: Bounds, b: Bounds) -> Option<Bounds> {
    let c = [
        a[0].max(b[0]),
        a[1].max(b[1]),
        a[2].min(b[2]),
        a[3].min(b[3]),
    ];
    (c[0] < c[2] && c[1] < c[3]).then_some(c)
}

pub(crate) fn css_rect(v: &Value, scale: f64, limits: Bounds) -> Option<Bounds> {
    let x = v["x"].as_f64()?;
    let y = v["y"].as_f64()?;
    let w = v["w"].as_f64()?;
    let h = v["h"].as_f64()?;
    if w <= 0. || h <= 0. {
        return None;
    }
    // Round outwards so fractional CSS coordinates don't trim the last pixel.
    intersection(
        [
            (x * scale).floor() as i32,
            (y * scale).floor() as i32,
            ((x + w) * scale).ceil() as i32,
            ((y + h) * scale).ceil() as i32,
        ],
        limits,
    )
}

// A late measurement from the previous taskbar offset or display can crop
// a perfectly valid Dock in half. Keep the last good bounds in that case.
fn dock_scale(v: &Value, layout: u32) -> Option<f64> {
    let scale = v["dpr"].as_f64()?;
    (v["layout"].as_u64() == Some(layout as u64) && (0.5..=8.).contains(&scale)).then_some(scale)
}

// A transient banner may claim only a small part of the upper right corner.
fn notice_bounds(r: &Value, scale: f64, w: i32, h: i32, top: i32) -> Option<Bounds> {
    css_rect(
        r,
        scale,
        [
            (w - (400. * scale).ceil() as i32).max(0),
            top,
            w,
            h.min((178. * scale).ceil() as i32),
        ],
    )
}

fn taskbar_height(screen: RECT, work: RECT, bar: RECT) -> i32 {
    let overlap = screen.right.min(bar.right) - screen.left.max(bar.left);
    if overlap < (screen.right - screen.left) / 2 || bar.bottom < screen.bottom - 3 {
        return 0;
    }
    // A temporarily revealed auto-hidden taskbar doesn't reserve work space.
    (screen.bottom - work.bottom.max(bar.top)).max(0)
}

// Limit pass-through to the two real resize corners and the short approach
// through transparent padding. Keep the menu labels and Dock icons intact.
fn resize_gaps(
    outer: Bounds,
    frame: Bounds,
    top: i32,
    dock: Option<Bounds>,
    scale: f64,
) -> Vec<Bounds> {
    let [l, t, r, b] = outer;
    let [x, y, right, bottom] = frame;
    let px = |n: f64| (n * scale).round() as i32;
    let mut gaps = Vec::new();
    if x >= right
        || y >= bottom
        || [x - l, y - t, r - right, b - bottom]
            .iter()
            .any(|d| *d < 0 || *d > px(18.))
    {
        return gaps;
    }
    let mut cut = |area: Bounds, start: i32, end: i32| {
        for segment in [
            [l, start, x + px(12.), end],
            [right - px(12.), start, r, end],
        ] {
            if let Some(part) = intersection(area, segment) {
                gaps.push(part);
            }
        }
    };
    cut([0, top - px(4.), i32::MAX, top], t, y);
    if let Some([a, edge, c, base]) = dock {
        // A collapsed Dock only has its five-pixel reveal target. Otherwise
        // the first 8px are transparent and the base has additional padding.
        if base - edge > px(15.) && b > bottom && bottom < edge + px(12.) {
            // Otherwise that padding would start Dock magnification before
            // the cursor could reach the native resize border underneath it.
            cut([a, edge, c, edge + px(12.)], bottom.min(edge), b);
        }
    }
    gaps
}

#[derive(Default)]
struct Foreground {
    external: bool,
    fullscreen: bool,
    resize: Option<(Bounds, Bounds)>,
}

fn covers_monitor(frame: Bounds, screen: Bounds, captioned_maximized: bool) -> bool {
    !captioned_maximized
        && frame[0] <= screen[0]
        && frame[1] <= screen[1]
        && frame[2] >= screen[2]
        && frame[3] >= screen[3]
}

// IsZoomed includes captioned desktop apps which respect the current work
// area, even when our own AppBar is reserving the first 29 logical pixels.
// The frame must belong to this monitor (a border overhang isn't enough).
fn hides_bars(frame: Bounds, screen: Bounds, zoomed: bool, caption: bool) -> bool {
    let mid_x = frame[0] + (frame[2] - frame[0]) / 2;
    let mid_y = frame[1] + (frame[3] - frame[1]) / 2;
    (zoomed && (screen[0]..screen[2]).contains(&mid_x) && (screen[1]..screen[3]).contains(&mid_y))
        || covers_monitor(frame, screen, zoomed && caption)
}

// Inspect the actual foreground HWND on this monitor. The app list in the
// shell refreshes much less frequently and can refer to an earlier foreground.
fn foreground(hwnd: HWND, screen: RECT) -> Foreground {
    unsafe {
        let mut pid = 0;
        if hwnd.is_null()
            || GetWindowThreadProcessId(hwnd, &mut pid) == 0
            || pid == std::process::id()
            || IsWindowVisible(hwnd) == 0
            || IsIconic(hwnd) != 0
        {
            return Foreground::default();
        }
        let mut result = Foreground {
            external: true,
            ..Default::default()
        };
        // Explorer can give its wallpaper or a taskbar focus for one frame
        // during minimize. These screen-sized windows aren't fullscreen apps.
        let mut class = [0u16; 64];
        let n = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
        if hwnd == GetShellWindow()
            || hwnd == GetDesktopWindow()
            || matches!(
                String::from_utf16_lossy(&class[..n as usize]).as_str(),
                "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
            )
        {
            return Foreground::default();
        }
        let zoomed = IsZoomed(hwnd) != 0;
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let mut outer = RECT::default();
        let mut frame = RECT::default();
        if GetWindowRect(hwnd, &mut outer) == 0 {
            return result;
        }
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            (&mut frame as *mut RECT).cast(),
            size_of::<RECT>() as u32,
        ) < 0
        {
            frame = outer;
        }
        let local = |r: RECT| {
            [
                r.left - screen.left,
                r.top - screen.top,
                r.right - screen.left,
                r.bottom - screen.top,
            ]
        };
        result.fullscreen = hides_bars(
            local(frame),
            local(screen),
            zoomed,
            style & WS_CAPTION == WS_CAPTION,
        );
        if !result.fullscreen && !zoomed && style & WS_THICKFRAME != 0 {
            result.resize = Some((local(outer), local(frame)));
        }
        result
    }
}

fn cursor(screen: RECT) -> Option<[i32; 2]> {
    let mut p = POINT::default();
    let mut info = CURSORINFO {
        cbSize: size_of::<CURSORINFO>() as u32,
        ..Default::default()
    };
    unsafe {
        if GetCursorPos(&mut p) == 0
            || p.x < screen.left
            || p.x >= screen.right
            || p.y < screen.top
            || p.y >= screen.bottom
            || (GetCursorInfo(&mut info) != 0 && info.flags & CURSOR_SHOWING == 0)
        {
            return None;
        }
    }
    Some([p.x - screen.left, p.y - screen.top])
}

const LEAVE_DELAY: Duration = Duration::from_millis(460);

#[derive(Default)]
struct Reveal {
    menu: Option<Instant>,
    dock: Option<Instant>,
}

impl Reveal {
    fn update(
        &mut self,
        now: Instant,
        point: Option<[i32; 2]>,
        top: i32,
        height: i32,
        dock: Option<Bounds>,
        scale: f64,
    ) -> (bool, bool) {
        let px = |n: f64| (n * scale).ceil() as i32;
        let top_edge = point.is_some_and(|[_, y]| y < px(2.));
        let bottom_edge = point.is_some_and(|[_, y]| y >= height - px(2.));
        let over_menu = point.is_some_and(|[_, y]| y < top + px(5.));
        let over_dock = point
            .zip(dock)
            .is_some_and(|([x, y], [l, t, r, b])| x >= l && x < r && y >= t && y < b);
        let keep = |expiry: &mut Option<Instant>, edge: bool, over: bool, opposite: bool| {
            if opposite {
                *expiry = None;
            } else if edge || (expiry.is_some_and(|t| t > now) && over) {
                *expiry = Some(now + LEAVE_DELAY);
            } else if expiry.is_some_and(|t| t <= now) {
                *expiry = None;
            }
            expiry.is_some()
        };
        (
            keep(&mut self.menu, top_edge, over_menu, bottom_edge),
            keep(&mut self.dock, bottom_edge, over_dock, top_edge),
        )
    }
}

struct Reservation {
    hwnd: HWND,
    thickness: i32,
}
impl Reservation {
    fn new() -> Self {
        // Invisible notification handles are independent from our painted window:
        // ABM_SETPOS cannot resize the entire desktop when Explorer reflows bars.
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
        Self { hwnd, thickness: 0 }
    }
    fn data(&self) -> APPBARDATA {
        APPBARDATA {
            cbSize: size_of::<APPBARDATA>() as u32,
            hWnd: self.hwnd,
            uEdge: ABE_TOP,
            uCallbackMessage: WM_APP + 88,
            ..Default::default()
        }
    }
    fn remove(&mut self) {
        if self.thickness > 0 {
            unsafe {
                SHAppBarMessage(ABM_REMOVE, &mut self.data());
            }
            self.thickness = 0;
        }
    }
    fn set(&mut self, screen: RECT, px: i32) -> bool {
        if px <= 0 {
            self.remove();
            return true;
        }
        if self.hwnd.is_null() {
            return false;
        }
        let mut data = self.data();
        unsafe {
            if self.thickness == 0 && SHAppBarMessage(ABM_NEW, &mut data) == 0 {
                return false;
            }
            self.thickness = px;
            data.rc = screen;
            data.rc.bottom = screen.top + px;
            SHAppBarMessage(ABM_QUERYPOS, &mut data);
            data.rc.bottom = data.rc.top + px;
            if SHAppBarMessage(ABM_SETPOS, &mut data) == 0 {
                self.remove();
                return false;
            }
            let r = data.rc;
            SetWindowPos(
                self.hwnd,
                null_mut(),
                r.left,
                r.top,
                r.right - r.left,
                r.bottom - r.top,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
        true
    }
}
impl Drop for Reservation {
    fn drop(&mut self) {
        self.remove();
        if !self.hwnd.is_null() {
            unsafe {
                DestroyWindow(self.hwnd);
            }
        }
    }
}

pub struct Edges {
    shelf: crate::stage::Shelf,
    events: EventProxy,
    view: WebView,
    surface: Window,
    top: Reservation,
    enabled: bool,
    ready: bool,
    visible: bool,
    paused: bool,
    immersive: bool,
    inside_full: bool,
    reveal: Reveal,
    draw_menu: bool,
    draw_dock: bool,
    mirror: (bool, bool, f64, bool),
    dirty: bool,
    dock_rect: Option<Bounds>,
    dock_layout: u32,
    hover_area: Option<Bounds>,
    resize_gaps: Vec<Bounds>,
    menu_gaps: Vec<Bounds>,
    scale: f64,
    screen: RECT,
    taskbar_px: i32,
    top_px: i32,
    switch_box: Option<Bounds>,
    notice_box: Option<Bounds>,
    geometry: Option<(Bounds, i32, usize)>,
    last_front: HWND,
    last_work: Option<(i32, i32)>,
}
impl Edges {
    pub fn new(
        loop_: &EventLoop<Message>,
        context: &mut WebContext,
        tx: EventProxy,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let events = tx.clone();
        let surface = WindowBuilder::new()
            .with_title("nearlyMac · 菜单栏与程序坞")
            .with_skip_taskbar(true)
            .with_decorations(false)
            .with_undecorated_shadow(false)
            .with_resizable(false)
            .with_transparent(true)
            .with_visible(false)
            .with_focused(false)
            .with_always_on_top(true)
            .build(loop_)?;
        // A click belongs to the current app until the shell dispatches a
        // deliberate menu or Dock action. Showing an edge never takes focus.
        unsafe {
            let hwnd = surface.hwnd() as HWND;
            let style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            SetWindowLongW(
                hwnd,
                GWL_EXSTYLE,
                (style | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) as i32,
            );
            if GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_NOACTIVATE == 0 {
                return Err("无法创建不抢焦点的程序坞窗口".into());
            }
        }
        let view = WebViewBuilder::new_with_web_context(context)
            .with_custom_protocol("luma".into(), |_, req| asset(req.uri().path()))
            .with_https_scheme(true)
            .with_transparent(true)
            .with_url("luma://localhost/edges")
            .with_navigation_handler(|s| {
                matches!(
                    s.as_str(),
                    "https://luma.localhost/edges" | "luma://localhost/edges"
                )
            })
            .with_focused(false)
            .with_devtools(false)
            .with_default_context_menus(false)
            .with_browser_accelerator_keys(false)
            .with_hotkeys_zoom(false)
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_ipc_handler(move |req| {
                if req.uri().host() != Some("luma.localhost") || req.uri().path() != "/edges" {
                    return;
                }
                if let Ok(value) = serde_json::from_str::<Value>(req.body()) {
                    let _ = tx.send_event(Message::Edge(value));
                }
            })
            .build(&surface)?;
        Ok(Self {
            shelf: crate::stage::Shelf::default(),
            events,
            view,
            surface,
            top: Reservation::new(),
            ready: false,
            enabled: false,
            visible: false,
            paused: false,
            immersive: false,
            inside_full: false,
            reveal: Reveal::default(),
            draw_menu: false,
            draw_dock: false,
            mirror: (false, false, 0., false),
            dirty: true,
            dock_rect: None,
            dock_layout: 0,
            hover_area: None,
            resize_gaps: Vec::new(),
            menu_gaps: Vec::new(),
            scale: 1.,
            screen: RECT::default(),
            taskbar_px: 0,
            top_px: 0,
            switch_box: None,
            notice_box: None,
            geometry: None,
            last_front: null_mut(),
            last_work: None,
        })
    }
    fn hwnd(&self) -> HWND {
        self.surface.hwnd() as _
    }
    pub fn is_active(&self) -> bool {
        self.geometry.is_some() && self.enabled && !self.paused
    }
    pub fn immersive(&self) -> bool {
        self.is_active() && self.immersive
    }
    // The shared companion HWND is topmost for the Dock. Its menu strip,
    // however, belongs behind ordinary applications except on edge reveal.
    pub fn occlude_menu(&mut self, gaps: Vec<Bounds>) {
        if self.menu_gaps != gaps {
            self.menu_gaps = gaps;
            self.dirty = true;
        }
    }
    pub fn transition(&self, data: &Value) -> Option<crate::nativefx::Request> {
        let s = self.screen;
        if !self.is_active() {
            return None;
        }
        crate::nativefx::Request::parse(
            data,
            [s.left, s.top, s.right, s.bottom],
            self.scale,
            self.hwnd(),
        )
    }
    fn sync_shell(&mut self, active: bool, menu: bool, offset: f64) {
        let reveal_title = active && !menu && self.inside_full && self.immersive && self.draw_menu;
        let next = (active, menu, offset, reveal_title);
        if self.mirror != next {
            self.mirror = next;
            let _ = self.events.send_event(Message::Mirror {
                active,
                menu,
                offset,
                reveal_title,
            });
        }
    }
    fn reset_geometry(&mut self) {
        self.shelf.clear();
        self.dock_rect = None;
        self.hover_area = None;
        self.resize_gaps.clear();
        self.show(false);
        self.top.remove();
        self.geometry = None;
        self.last_work = None;
        self.dirty = true;
    }
    pub fn release(&mut self) {
        self.reset_geometry();
        self.draw_menu = false;
        self.draw_dock = false;
        self.reveal = Reveal::default();
        self.switch_box = None;
        self.notice_box = None;
        self.immersive = false;
        self.taskbar_px = 0;
        self.last_front = null_mut();
        self.sync_shell(false, false, 0.);
    }
    pub fn pause(&mut self) {
        self.paused = true;
        self.release();
    }
    pub fn configure(&mut self, data: &Value) {
        self.enabled = data["enabled"] == true;
        self.inside_full = data["insideFull"] == true;
    }
    pub fn report(&self) -> Value {
        json!({"active":self.geometry.is_some(),"top":self.top.thickness,"bottom":0,
               "stageItems":self.shelf.boxes.len(),"stageViews":self.shelf.count(),
               "taskbar":self.taskbar_px,"dockRect":self.dock_rect,
               "immersive":self.immersive,"menu":self.draw_menu,"dock":self.draw_dock,"titleBelowMenu":self.mirror.3,
               "visible":self.visible,"work":self.last_work})
    }
    pub fn control(&mut self, v: &Value) {
        if v["ready"] == true {
            self.ready = true;
        }
        let before = (
            self.dock_rect,
            self.hover_area,
            self.switch_box,
            self.notice_box,
        );
        let width = self.screen.right - self.screen.left;
        let height = self.screen.bottom - self.screen.top;
        let base = height - self.taskbar_px;
        let lower = [
            0,
            (base - (self.scale * 350.) as i32).max(self.top_px),
            width,
            base,
        ];
        if let Some(scale) = dock_scale(v, self.dock_layout) {
            if let Some(dock) = v.get("dockRect") {
                self.dock_rect = css_rect(dock, scale, lower);
            }
            if let Some(expanded) = v["expanded"].as_bool() {
                self.hover_area = if expanded {
                    css_rect(v, scale, lower)
                } else {
                    None
                };
            }
        }
        if let Some(r) = v.get("switch") {
            self.switch_box = css_rect(r, self.scale, [0, 0, width, height]);
        }
        if let Some(r) = v.get("noticeRect") {
            self.notice_box = if self.immersive || !self.is_active() {
                None
            } else {
                notice_bounds(r, self.scale, width, height, self.top_px)
            };
        }
        if let Some(items) = v.get("stageRects") {
            if self.immersive || !self.is_active() {
                self.shelf.clear();
            } else {
                let clip = [
                    0,
                    self.top_px,
                    width.min((196. * self.scale).ceil() as i32),
                    base,
                ];
                self.shelf.apply(self.hwnd(), items, self.scale, clip);
            }
            self.dirty = true;
        }
        self.dirty |= before
            != (
                self.dock_rect,
                self.hover_area,
                self.switch_box,
                self.notice_box,
            );
    }
    pub fn paint(&self, v: &Value) {
        if self.ready {
            let _ = self.view.evaluate_script(&format!("window.receive?.({v})"));
        }
    }
    fn show(&mut self, on: bool) {
        if on == self.visible {
            return;
        }
        self.visible = on;
        unsafe {
            if on {
                SetWindowPos(
                    self.hwnd(),
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
            } else {
                ShowWindow(self.hwnd(), SW_HIDE);
            }
        }
    }
    fn crop(&self) -> bool {
        let s = self.screen;
        let w = s.right - s.left;
        let h = s.bottom - s.top;
        if w < 1 || h < 1 {
            return false;
        }
        // Only the menu, Dock, and active overlays own pixels. Elsewhere the
        // window underneath receives mouse and pen input directly.
        unsafe {
            let menu_height = if self.draw_menu { self.top_px } else { 0 };
            let r = CreateRectRgn(0, 0, w, menu_height);
            if r.is_null() {
                return false;
            }
            let combine = |[l, t, x, y]: Bounds, mode| {
                let part = CreateRectRgn(l, t, x, y);
                if !part.is_null() {
                    CombineRgn(r, r, part, mode);
                    DeleteObject(part);
                }
            };
            if !self.immersive {
                for gap in &self.menu_gaps {
                    combine(*gap, RGN_DIFF);
                }
            }
            if let Some(dock) = self.dock_rect.filter(|_| self.draw_dock) {
                combine(dock, RGN_OR);
            }
            if !self.immersive {
                for area in &self.shelf.boxes {
                    combine(*area, RGN_OR);
                }
            }
            for gap in &self.resize_gaps {
                combine(*gap, RGN_DIFF);
            }
            // While the pointer is over the Dock, magnified icons and tooltips
            // may extend into those gaps. They take priority until pointerleave.
            if let Some(area) = self.hover_area.filter(|_| self.draw_dock) {
                combine(area, RGN_OR);
            }
            if let Some([l, t, x, y]) = self.switch_box {
                let island = CreateRoundRectRgn(l, t, x + 1, y + 1, 36, 36);
                CombineRgn(r, r, island, RGN_OR);
                DeleteObject(island);
            }
            if let Some([l, t, x, y]) = self.notice_box.filter(|_| !self.immersive) {
                let d = (self.scale * 40.).round() as i32;
                let box_rgn = CreateRoundRectRgn(l, t, x + 1, y + 1, d, d);
                if !box_rgn.is_null() {
                    CombineRgn(r, r, box_rgn, RGN_OR);
                    DeleteObject(box_rgn);
                }
            }
            if SetWindowRgn(self.hwnd(), r, 1) == 0 {
                DeleteObject(r);
                return false;
            }
            true
        }
    }
    pub fn update(&mut self, main: &Window) {
        let base = main.hwnd() as HWND;
        unsafe {
            let fg = GetForegroundWindow();
            if fg == base && !main.is_minimized() {
                self.paused = false;
            }
            if !self.ready || self.paused || !self.enabled || main.is_minimized() {
                if self.geometry.is_some() {
                    self.release();
                }
                return;
            }
            let mut mi = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if GetMonitorInfoW(MonitorFromWindow(base, MONITOR_DEFAULTTOPRIMARY), &mut mi) == 0 {
                return;
            }
            let s = mi.rcMonitor;
            let scale = main.scale_factor();
            let top = (29. * scale).round() as i32;
            let front = if fg.is_null() || fg == self.hwnd() {
                // A foreground hand-off can briefly report no window. Preserve
                // ownership so no duplicate menu or Dock flashes during Alt+Tab.
                Foreground {
                    external: self.mirror.1,
                    fullscreen: self.immersive,
                    resize: None,
                }
            } else if fg == base {
                Foreground::default()
            } else {
                foreground(fg, s)
            };
            let taskbar = FindWindowW(w!("Shell_TrayWnd"), null());
            let mut tb = RECT::default();
            let reserved = if !taskbar.is_null() && GetWindowRect(taskbar, &mut tb) != 0 {
                taskbar_height(s, mi.rcWork, tb)
            } else {
                0
            };
            let geometry = ([s.left, s.top, s.right, s.bottom], top, taskbar as usize);
            let work = (mi.rcWork.top, mi.rcWork.bottom);
            // Re-register when Explorer restarts. Windows removes AppBar reservations
            // automatically on window destruction, with explicit removal on normal exit.
            let changed = self.geometry != Some(geometry) || self.scale != scale;
            if changed {
                self.reset_geometry();
                self.screen = s;
                self.scale = scale;
                self.top_px = top;
                SetWindowPos(
                    self.hwnd(),
                    HWND_TOPMOST,
                    s.left,
                    s.top,
                    s.right - s.left,
                    s.bottom - s.top,
                    SWP_NOACTIVATE,
                );
                self.geometry = Some(geometry);
            }
            // The desktop itself always covers the monitor. Let the internal
            // window manager tell us when its frontmost window is maximized.
            let internal = fg == base && self.inside_full;
            let external_title = front.external;
            let fullscreen = front.fullscreen || internal;
            let full_changed = self.immersive != fullscreen;
            self.immersive = fullscreen;
            if fullscreen && !self.shelf.boxes.is_empty() {
                self.shelf.clear();
                self.dirty = true;
            }
            self.shelf.retain_live();
            // A revealed menu floats above the app. Moving within the reveal
            // area must never resize a maximized app or restart its animation.
            let reserved_top = if fullscreen { 0 } else { top };
            if (changed || self.top.thickness != reserved_top) && !self.top.set(s, reserved_top) {
                self.release();
                self.enabled = false;
                return;
            }
            if full_changed || changed || fg != self.last_front {
                self.reveal = Reveal::default();
            }
            if self.immersive || changed {
                self.dirty |= self.notice_box.take().is_some();
            }
            // Keep one baseline across foreground changes, even when the
            // desktop covers Explorer's reserved taskbar. Fullscreen still
            // reveals the Dock at the physical screen edge.
            let offset = if self.immersive { 0 } else { reserved };
            let moved = self.taskbar_px != offset;
            if changed || moved {
                self.taskbar_px = offset;
                // Discard the old hit area until the WebView reports its new
                // position. The taskbar underneath stays clickable during reflow.
                self.dock_rect = None;
                self.hover_area = None;
                self.dock_layout = self.dock_layout.wrapping_add(1);
            }
            self.last_work = Some(work);
            let (menu, dock) = if self.immersive {
                self.reveal.update(
                    Instant::now(),
                    cursor(s),
                    // Keep the revealed bar steady while moving from it to
                    // the traffic lights in an internal app's title bar.
                    if internal {
                        top + (54. * scale).ceil() as i32
                    } else {
                        top
                    },
                    s.bottom - s.top,
                    self.hover_area.or(self.dock_rect),
                    scale,
                )
            } else {
                // Both bars stay on the same HWND across foreground changes.
                (true, true)
            };
            let layers_changed = (menu, dock) != (self.draw_menu, self.draw_dock);
            self.draw_menu = menu;
            self.draw_dock = dock;
            if !dock {
                self.hover_area = None;
            }
            if changed || moved || full_changed || (self.immersive && layers_changed) {
                self.paint(&json!({
                    "layout":self.dock_layout, "taskbarPixels":offset,
                    "edgeReveal":{"immersive":self.immersive,"menu":menu,"dock":dock}
                }));
            }
            let gaps = front
                .resize
                .map(|(outer, frame)| resize_gaps(outer, frame, top, self.dock_rect, scale))
                .unwrap_or_default();
            if self.dirty || moved || full_changed || layers_changed || gaps != self.resize_gaps {
                self.resize_gaps = gaps;
                if !self.crop() {
                    // Fail closed rather than let an unclipped overlay capture
                    // pointer input across a maximized or fullscreen application.
                    self.release();
                    self.enabled = false;
                    return;
                }
                self.dirty = false;
            }
            self.sync_shell(true, external_title, offset as f64 / scale);
            self.show(menu || (dock && self.dock_rect.is_some()) || self.switch_box.is_some());
            if self.visible
                && fg != self.last_front
                && (self.immersive
                    || GetWindowLongW(self.hwnd(), GWL_EXSTYLE) as u32 & WS_EX_TOPMOST == 0)
            {
                SetWindowPos(
                    self.hwnd(),
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOMOVE,
                );
            }
            self.last_front = fg;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notice_never_claims_the_desktop_or_menu() {
        assert_eq!(notice_bounds(&Value::Null, 1.5, 3840, 2160, 44), None);
        assert_eq!(
            notice_bounds(&json!({"x":0,"y":0,"w":3000,"h":3000}), 1.5, 3840, 2160, 44),
            Some([3240, 44, 3840, 267])
        );
        assert_eq!(
            notice_bounds(
                &json!({"x":2192,"y":42,"w":352,"h":84.1}),
                1.5,
                3840,
                2160,
                44
            ),
            Some([3288, 63, 3816, 190])
        );
        assert_eq!(
            notice_bounds(&json!({"x":400,"y":480,"w":350,"h":60}), 1., 1920, 1080, 29),
            None
        );
    }

    #[test]
    fn maximized_work_area_hides_bars_only_on_its_own_screen() {
        let screen = [0, 0, 3840, 2160];
        let work = [0, 44, 3840, 2088];
        assert!(hides_bars(work, screen, true, true));
        assert!(hides_bars([0, 0, 3840, 2088], screen, true, true));
        assert!(hides_bars(screen, screen, false, false));
        assert!(!hides_bars(work, screen, false, true));
        assert!(!hides_bars([-3848, -8, 8, 2120], screen, true, true));
        assert!(!hides_bars([3840, 0, 5760, 1080], screen, true, false));
    }

    #[test]
    fn fullscreen_requires_covering_the_correct_monitor() {
        let screen = [0, 0, 1920, 1080];
        assert!(covers_monitor(screen, screen, false));
        assert!(!covers_monitor(screen, screen, true));
        assert!(!covers_monitor([0, 29, 1920, 1080], screen, false));
        assert!(!covers_monitor([0, 0, 1920, 1032], screen, false));
        assert!(!covers_monitor([-1920, 0, 0, 1080], screen, false));
    }

    #[test]
    fn fullscreen_edges_reveal_independently_and_expire_on_leave() {
        let mut reveal = Reveal::default();
        let start = Instant::now();
        let dock = Some([280, 980, 1640, 1080]);
        let mut sample =
            |millis, p| reveal.update(start + Duration::from_millis(millis), p, 29, 1080, dock, 1.);
        assert_eq!(sample(0, Some([500, 15])), (false, false));
        assert_eq!(sample(10, Some([500, 0])), (true, false));
        assert_eq!(sample(300, Some([500, 20])), (true, false));
        assert_eq!(sample(600, Some([500, 310])), (true, false));
        assert_eq!(sample(800, Some([500, 310])), (false, false));
        assert_eq!(sample(900, Some([500, 1050])), (false, false));
        assert_eq!(sample(950, Some([500, 1079])), (false, true));
        assert_eq!(sample(1200, Some([500, 1000])), (false, true));
        assert_eq!(sample(1500, Some([500, 0])), (true, false));
        assert_eq!(sample(1600, Some([500, 1079])), (false, true));
        assert_eq!(sample(2200, None), (false, false));
    }

    #[test]
    fn dock_occupies_its_measured_width_and_clips_at_the_taskbar() {
        let area = [0, 600, 1600, 950];
        let dock = json!({"x":100.2,"y":680,"w":960.5,"h":110});
        assert_eq!(css_rect(&dock, 1.25, area), Some([125, 850, 1326, 950]));
        let hidden = json!({"x":200,"y":945,"w":1200,"h":5});
        assert_eq!(css_rect(&hidden, 1., area), Some([200, 945, 1400, 950]));
        assert_eq!(css_rect(&Value::Null, 1., area), None);
        assert_eq!(
            css_rect(&json!({"x":0,"y":951,"w":1600,"h":5}), 1., area),
            None
        );
    }

    #[test]
    fn dock_crop_uses_the_companion_dpi_and_rejects_stale_layouts() {
        let msg = json!({"layout":12, "dpr":1.25, "dockRect":{"x":40,"y":688,"w":800,"h":80}});
        let scale = dock_scale(&msg, 12).unwrap();
        assert_eq!(
            css_rect(&msg["dockRect"], scale, [0, 500, 1600, 960]),
            Some([50, 860, 1050, 960])
        );
        assert_eq!(dock_scale(&msg, 13), None);
        assert_eq!(dock_scale(&json!({"layout":12, "dpr":0}), 12), None);
        assert_eq!(dock_scale(&json!({"dpr":1.25}), 12), None);
    }

    #[test]
    fn only_a_bottom_taskbar_on_this_monitor_offsets_the_dock() {
        let screen = RECT {
            left: -1920,
            top: 0,
            right: 0,
            bottom: 1080,
        };
        let work = RECT {
            top: 29,
            bottom: 1032,
            ..screen
        };
        let taskbar = RECT {
            top: 1032,
            ..screen
        };
        assert_eq!(taskbar_height(screen, work, taskbar), 48);
        assert_eq!(taskbar_height(screen, screen, taskbar), 0);
        assert_eq!(
            taskbar_height(
                screen,
                work,
                RECT {
                    left: 0,
                    right: 1920,
                    ..taskbar
                }
            ),
            0
        );
        assert_eq!(
            taskbar_height(
                screen,
                work,
                RECT {
                    right: -1870,
                    ..screen
                }
            ),
            0
        );
    }

    #[test]
    fn only_resize_corners_over_padding_pass_through() {
        let outer = [45, 80, 900, 995];
        let frame = [52, 80, 893, 988];
        let dock = Some([240, 980, 1460, 1080]);
        let gaps = resize_gaps(outer, frame, 29, dock, 1.);
        // The left corner is outside the Dock. There is no full-width gap.
        assert_eq!(gaps, vec![[881, 980, 900, 992]]);
        assert!(resize_gaps(outer, outer, 29, dock, 1.).is_empty());
        assert!(resize_gaps(outer, frame, 29, None, 1.).is_empty());
        assert!(resize_gaps(outer, frame, 29, Some([240, 988, 1460, 993]), 1.).is_empty());
        assert!(resize_gaps(outer, [52, 80, 893, 950], 29, dock, 1.).is_empty());
        assert_eq!(
            resize_gaps([38, 48, 1800, 1000], [52, 58, 1786, 986], 58, None, 2.),
            vec![[38, 50, 76, 58], [1762, 50, 1800, 58]]
        );
    }
}
