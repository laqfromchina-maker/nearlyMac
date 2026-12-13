//! A private helper holds an in-memory copy of the user's normal arrow. It
//! restores that one cursor on pipe closure, even if the desktop owner crashes.
use std::{
    io::{self, Read, Write},
    mem::size_of,
    os::windows::{io::AsRawHandle, process::CommandExt},
    process::{Child, Command, Stdio},
    ptr::null_mut,
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::POINT,
    Graphics::Gdi::*,
    Storage::FileSystem::{GetFileType, FILE_TYPE_PIPE},
    System::Threading::CREATE_NO_WINDOW,
    UI::{
        Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON},
        WindowsAndMessaging::*,
    },
};

const START: &[u8] = b"nearlyMac\0cursor\0temporary-arrow\0v1\n";
const START_FAILED: i32 = 23;
const RESTORE_FAILED: i32 = 24;
const RESIZE_FAILED: i32 = 25;
const ENLARGE: u8 = 1;
const NORMAL: u8 = 2;

/// Keep one prior sample and a few direction/timing counters. No trail is
/// recorded. Dot products work for vertical, horizontal and diagonal gestures.
#[derive(Default)]
pub struct Shake {
    previous: Option<(i32, i32, Instant)>,
    movement: (f64, f64),
    axis: Option<(f64, f64)>,
    last_motion: Option<Instant>,
    last_turn: Option<Instant>,
    turns: u8,
    until: Option<Instant>,
}

impl Shake {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn sample(&mut self) -> bool {
        let mut point = POINT::default();
        // A window drag is not a request to locate the arrow. Switching the
        // system cursor in the middle of pointer capture also causes jank.
        if [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
            .into_iter()
            .any(|b| unsafe { GetAsyncKeyState(i32::from(b)) < 0 })
            || unsafe { GetCursorPos(&mut point) } == 0
        {
            *self = Self::new();
            return false;
        }
        self.feed(point.x, point.y, Instant::now())
    }

    fn feed(&mut self, x: i32, y: i32, now: Instant) -> bool {
        let held = self.until.is_some_and(|end| now < end);
        let Some((px, py, then)) = self.previous.replace((x, y, now)) else {
            return false;
        };
        let elapsed = now.saturating_duration_since(then);
        if self
            .last_motion
            .is_some_and(|t| now.duration_since(t) > Duration::from_millis(100))
            || self
                .last_turn
                .is_some_and(|t| now.duration_since(t) > Duration::from_millis(180))
        {
            self.movement = (0., 0.);
            self.axis = None;
            self.turns = 0;
            self.last_turn = None;
        }
        let (dx, dy) = (f64::from(x) - f64::from(px), f64::from(y) - f64::from(py));
        let step = dx.hypot(dy);
        // A long gap, cursor warp or slow correction is not a fast stroke.
        if elapsed.is_zero()
            || elapsed > Duration::from_millis(100)
            || step > 1200.
            || step < (elapsed.as_secs_f64() * 600.).max(5.)
        {
            return held;
        }
        self.last_motion = Some(now);
        let (mut mx, mut my) = self.movement;
        if mx * dx + my * dy < 0. {
            (mx, my) = (0., 0.);
        }
        self.movement = (mx + dx, my + dy);
        let (sx, sy) = self.movement;
        let travel = sx.hypot(sy);
        if travel < 70. {
            return held;
        }
        self.movement = (0., 0.);
        let (nx, ny) = (sx / travel, sy / travel);
        if let Some((ax, ay)) = self.axis.replace((nx, ny)) {
            let dot = nx * ax + ny * ay;
            if dot < -0.65 {
                self.turns = self.turns.saturating_add(1);
                self.last_turn = Some(now);
                if self.turns >= 3 {
                    self.until = Some(now + Duration::from_millis(800));
                    return true;
                }
            } else if dot < 0.65 {
                self.turns = 0;
                self.last_turn = Some(now);
            }
        } else {
            self.last_turn = Some(now);
        }
        held
    }
}

// Coordinates in the same 32-unit view box as ui/cursor.css.
const SHAPE: [(f32, f32); 7] = [
    (2.5, 2.0),
    (2.5, 21.8),
    (7.1, 17.4),
    (10.9, 26.3),
    (14.6, 24.7),
    (10.8, 16.0),
    (17.2, 16.0),
];

fn distance(x: f32, y: f32) -> f32 {
    let (mut ax, mut ay) = SHAPE[SHAPE.len() - 1];
    let mut inside = false;
    let mut nearest = f32::MAX;
    for (bx, by) in SHAPE {
        let (dx, dy) = (bx - ax, by - ay);
        let (u, v) = (x - ax, y - ay);
        let t = ((u * dx + v * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
        nearest = nearest.min((u - t * dx).powi(2) + (v - t * dy).powi(2));
        if (ay > y) != (by > y) && u < dx * v / dy {
            inside = !inside;
        }
        (ax, ay) = (bx, by);
    }
    if inside {
        -nearest.sqrt()
    } else {
        nearest.sqrt()
    }
}

// Supersampled, premultiplied BGRA, with a rounded rim and a soft offset shadow.
fn raster(size: usize) -> Vec<u32> {
    let scale = 32.0 / size as f32;
    let taps = if size <= 64 { 4 } else { 2 };
    let n = (taps * taps) as f32;
    let mut pixels = vec![0; size * size];
    for (i, dst) in pixels.iter_mut().enumerate() {
        let (x, y) = ((i % size) as f32, (i / size) as f32);
        let mut a = 0.0;
        let mut grey = 0.0;
        let mut blue = 0.0;
        for sy in 0..taps {
            for sx in 0..taps {
                let px = (x + (sx as f32 + 0.5) / taps as f32) * scale;
                let py = (y + (sy as f32 + 0.5) / taps as f32) * scale;
                let d = distance(px, py);
                if d <= 1.35 {
                    a += 255.0;
                    grey += if d <= 0.16 { 19.0 } else { 255.0 };
                    blue += if d <= 0.16 { 20.0 } else { 255.0 };
                } else if d < 5.0 {
                    let t = ((3.45 - distance(px - 0.45, py - 1.1)) / 4.2).clamp(0.0, 1.0);
                    a += 92.0 * t * t * (3.0 - 2.0 * t);
                }
            }
        }
        let channel = |v: f32| (v / n).round() as u32;
        *dst = (channel(a) << 24) | (channel(grey) << 16) | (channel(grey) << 8) | channel(blue);
    }
    pixels
}

fn bitmap_info(width: i32, height: i32) -> BITMAPINFO {
    BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..Default::default()
        },
        ..Default::default()
    }
}

struct Bitmap(HBITMAP);
impl Drop for Bitmap {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                DeleteObject(self.0);
            }
        }
    }
}

fn arrow(size: i32) -> Option<HCURSOR> {
    let pixels = raster(size as usize);
    let stride = ((size as usize + 15) / 16) * 2;
    let mut bits = vec![0xff_u8; stride * size as usize];
    for (i, p) in pixels.iter().enumerate() {
        if p >> 24 >= 128 {
            let (x, y) = (i % size as usize, i / size as usize);
            bits[y * stride + x / 8] &= !(0x80 >> (x % 8));
        }
    }
    let hot = (size as u32 * 2 + 16) / 32;
    unsafe {
        let mut data = null_mut();
        let color = Bitmap(CreateDIBSection(
            null_mut(),
            &bitmap_info(size, size),
            DIB_RGB_COLORS,
            &mut data,
            null_mut(),
            0,
        ));
        let mask = Bitmap(CreateBitmap(size, size, 1, 1, bits.as_ptr().cast()));
        if data.is_null() || color.0.is_null() || mask.0.is_null() {
            return None;
        }
        data.cast::<u32>()
            .copy_from_nonoverlapping(pixels.as_ptr(), pixels.len());
        let handle = CreateIconIndirect(&ICONINFO {
            fIcon: 0,
            xHotspot: hot,
            yHotspot: hot,
            hbmMask: mask.0,
            hbmColor: color.0,
        });
        (!handle.is_null()).then_some(handle)
    }
}

#[derive(PartialEq)]
struct Appearance {
    size: i32,
    hotspot: (u32, u32),
    pixels: Vec<u32>,
}

// A manual scheme change while nearlyMac is open takes precedence over our
// backup. System cursor handles are shared, so compare appearance, not handles.
fn appearance(cursor: HCURSOR) -> Option<Appearance> {
    unsafe {
        let mut info = ICONINFO::default();
        if GetIconInfo(cursor, &mut info) == 0 {
            return None;
        }
        let mask = Bitmap(info.hbmMask);
        let color = Bitmap(info.hbmColor);
        let bmp = if color.0.is_null() { mask.0 } else { color.0 };
        let mut size = BITMAP::default();
        if GetObjectW(
            bmp,
            size_of::<BITMAP>() as i32,
            (&mut size as *mut BITMAP).cast(),
        ) == 0
            || !(1..=512).contains(&size.bmWidth)
            || !(1..=1024).contains(&size.bmHeight)
        {
            return None;
        }
        let mut pixels = vec![0_u32; (size.bmWidth * size.bmHeight) as usize];
        let dc = CreateCompatibleDC(null_mut());
        if dc.is_null() {
            return None;
        }
        let lines = GetDIBits(
            dc,
            bmp,
            0,
            size.bmHeight as u32,
            pixels.as_mut_ptr().cast(),
            &mut bitmap_info(size.bmWidth, size.bmHeight),
            DIB_RGB_COLORS,
        );
        DeleteDC(dc);
        (lines == size.bmHeight).then_some(Appearance {
            size: size.bmWidth,
            hotspot: (info.xHotspot, info.yHotspot),
            pixels,
        })
    }
}

fn current() -> HCURSOR {
    unsafe { LoadCursorW(null_mut(), IDC_ARROW) }
}

struct Backup {
    cursor: HCURSOR,
    size: i32,
    installed: Option<Appearance>,
}
impl Drop for Backup {
    fn drop(&mut self) {
        unsafe {
            DestroyCursor(self.cursor);
        }
    }
}

impl Backup {
    fn install() -> Option<Self> {
        let original = current();
        if original.is_null() {
            return None;
        }
        // CopyImage also supports animated cursors. No LR_COPYRETURNORG or
        // LR_SHARED: SetSystemCursor consumes the supplied handle.
        let cursor = unsafe { CopyImage(original, IMAGE_CURSOR, 0, 0, 0) };
        if cursor.is_null() || cursor == original {
            return None;
        }
        let size = appearance(cursor)
            .map(|p| p.size)
            .unwrap_or_else(|| unsafe { GetSystemMetrics(SM_CXCURSOR) })
            .clamp(16, 512);
        let mut backup = Self {
            cursor,
            size,
            installed: None,
        };
        backup.resize(false).then_some(backup)
    }

    fn replaced(&self) -> bool {
        self.installed
            .as_ref()
            .is_some_and(|ours| appearance(current()).is_some_and(|now| *ours != now))
    }

    fn resize(&mut self, enlarged: bool) -> bool {
        if self.replaced() {
            return true;
        }
        let size = if enlarged {
            (self.size * 3).min(512)
        } else {
            self.size
        };
        let Some(replacement) = arrow(size) else {
            return false;
        };
        if unsafe { SetSystemCursor(replacement, OCR_NORMAL) } == 0 {
            return false;
        }
        self.installed = appearance(current());
        true
    }

    fn restore(self) -> bool {
        for _ in 0..4 {
            if self.replaced() {
                return true;
            }
            let copy = unsafe { CopyImage(self.cursor, IMAGE_CURSOR, 0, 0, 0) };
            if !copy.is_null()
                && copy != self.cursor
                && unsafe { SetSystemCursor(copy, OCR_NORMAL) } != 0
            {
                return true;
            }
            thread::sleep(Duration::from_millis(100));
        }
        false
    }
}

fn session<T>(
    mut pipe: impl Read,
    install: impl FnOnce() -> Option<T>,
    mut resize: impl FnMut(&mut T, bool) -> bool,
    restore: impl FnOnce(T) -> bool,
) -> Result<(), i32> {
    let mut header = [0; START.len()];
    if pipe.read_exact(&mut header).is_err() || header != START {
        return Ok(());
    }
    let mut backup = install().ok_or(START_FAILED)?;
    let mut enlarged = false;
    let mut failed = false;
    // EOF on a clean exit and a broken pipe after a crash both end the session.
    let mut byte = [0];
    while pipe.read_exact(&mut byte).is_ok() {
        let active = match byte[0] {
            ENLARGE => true,
            NORMAL => false,
            _ => break,
        };
        if enlarged != active && !resize(&mut backup, active) {
            failed = true;
            break;
        }
        enlarged = active;
    }
    if !restore(backup) {
        Err(RESTORE_FAILED)
    } else if failed {
        Err(RESIZE_FAILED)
    } else {
        Ok(())
    }
}

pub fn helper() {
    let input = io::stdin();
    if unsafe { GetFileType(input.as_raw_handle()) } != FILE_TYPE_PIPE {
        return;
    }
    if let Err(code) = session(
        input.lock(),
        Backup::install,
        Backup::resize,
        Backup::restore,
    ) {
        std::process::exit(code);
    }
}

fn launch() -> io::Result<Child> {
    let mut child = Command::new(std::env::current_exe()?)
        .arg("--cursor-session")
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    child
        .stdin
        .as_mut()
        .ok_or_else(|| io::Error::other("无法建立鼠标指针控制管道"))?
        .write_all(START)?;
    Ok(child)
}

pub struct Cursor {
    child: Option<Child>,
    failed: bool,
    enlarged: bool,
}

impl Cursor {
    pub fn new() -> Self {
        Self {
            child: None,
            failed: false,
            enlarged: false,
        }
    }

    fn release(&mut self) {
        self.enlarged = false;
        if let Some(child) = self.child.as_mut() {
            drop(child.stdin.take());
        }
    }

    pub fn enlarge(&mut self, active: bool) -> Result<(), String> {
        if self.enlarged == active {
            return Ok(());
        }
        let Some(pipe) = self.child.as_mut().and_then(|c| c.stdin.as_mut()) else {
            return Ok(());
        };
        if pipe
            .write_all(&[if active { ENLARGE } else { NORMAL }])
            .is_err()
        {
            self.release();
            self.failed = true;
            return Err("无法切换鼠标指针大小".into());
        }
        self.enlarged = active;
        Ok(())
    }

    pub fn update(&mut self, active: bool) -> Result<(), String> {
        if !active {
            self.release();
            self.failed = false;
        }
        if let Some(child) = self.child.as_mut() {
            let running = child.stdin.is_some();
            let status = match child.try_wait() {
                Ok(None) => return Ok(()),
                Ok(Some(status)) => status,
                Err(e) => {
                    self.child = None;
                    self.failed = active;
                    return Err(format!("无法检查鼠标指针状态（{e}）"));
                }
            };
            self.child = None;
            if running || !status.success() {
                self.failed = active;
                return Err(match status.code() {
                    Some(START_FAILED) => "无法备份或切换 Windows 鼠标指针",
                    Some(RESTORE_FAILED) => "未能还原鼠标指针，请检查 Windows 鼠标设置",
                    Some(RESIZE_FAILED) => "无法切换指针大小，已恢复原指针",
                    _ => "指针辅助进程意外退出，请检查 Windows 鼠标设置",
                }
                .into());
            }
        }
        if active && !self.failed {
            self.enlarged = false;
            match launch() {
                Ok(child) => self.child = Some(child),
                Err(e) => {
                    self.failed = true;
                    return Err(format!("无法启动指针辅助进程（{e}）"));
                }
            }
        }
        Ok(())
    }
}

impl Drop for Cursor {
    fn drop(&mut self) {
        self.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_valid_pipe_handshake_activates_the_arrow() {
        assert_eq!(
            session(
                &START[..START.len() - 1],
                || None::<()>,
                |_, _| panic!(),
                |_| panic!()
            ),
            Ok(())
        );
        assert_eq!(
            session(
                &[0; START.len()][..],
                || None::<()>,
                |_, _| panic!(),
                |_| panic!()
            ),
            Ok(())
        );
        assert_eq!(
            session(START, || None::<()>, |_, _| panic!(), |_| panic!()),
            Err(START_FAILED)
        );
    }

    #[test]
    fn eof_restores_the_original_even_if_the_parent_is_gone() {
        let mut restored = false;
        let result = session(
            START,
            || Some(73),
            |_, _| panic!(),
            |n| {
                restored = n == 73;
                true
            },
        );
        assert!(restored);
        assert_eq!(result, Ok(()));
        assert_eq!(
            session(START, || Some(1), |_, _| panic!(), |_| false),
            Err(RESTORE_FAILED)
        );
    }

    #[test]
    fn resizing_does_not_replace_the_original_backup() {
        let mut commands = START.to_vec();
        commands.extend([NORMAL, ENLARGE, ENLARGE, NORMAL, ENLARGE]);
        let mut changes = vec![];
        let mut restored = false;
        let result = session(
            commands.as_slice(),
            || Some(42),
            |backup, large| {
                assert_eq!(*backup, 42);
                changes.push(large);
                true
            },
            |backup| {
                restored = backup == 42;
                true
            },
        );
        assert_eq!(result, Ok(()));
        assert_eq!(changes, [true, false, true]);
        assert!(restored);
        assert_eq!(
            session(commands.as_slice(), || Some(()), |_, _| false, |_| true),
            Err(RESIZE_FAILED)
        );
    }

    #[test]
    fn rapid_reversals_in_any_direction_enlarge_for_800ms() {
        for (dx, dy) in [(25, 0), (0, -25), (-20, 20)] {
            let mut s = Shake::new();
            let mut now = Instant::now();
            let (mut x, mut y) = (-940, 350);
            assert!(!s.feed(x, y, now));
            for stroke in 0..6 {
                let sign = if stroke % 2 == 0 { 1 } else { -1 };
                for step in 0..3 {
                    x += dx * sign;
                    y += dy * sign;
                    now += Duration::from_millis(25);
                    assert_eq!(s.feed(x, y, now), stroke > 3 || (stroke == 3 && step == 2));
                }
            }
            assert!(s.feed(x, y, now + Duration::from_millis(780)));
            assert!(!s.feed(x, y, now + Duration::from_millis(810)));
        }
    }

    #[test]
    fn rejects_slow_movements_small_jitter_and_sweeps() {
        let start = Instant::now();
        for (dx, period) in [(8, 16), (40, 1), (90, 100), (30, 12)] {
            let mut s = Shake::new();
            let mut x = 0;
            for i in 0..120 {
                x += if i / period % 2 == 0 { dx } else { -dx };
                assert!(!s.feed(x, 90, start + Duration::from_millis(i * 25)));
            }
        }
    }

    #[test]
    fn arrow_has_a_smooth_white_border_and_a_black_core() {
        for size in [32, 48, 64, 96] {
            let p = raster(size);
            assert_eq!(p.len(), size * size);
            assert_eq!(p[0], 0);
            assert_eq!(p[(size / 3) * size + size / 6], 0xff131314);
            assert!(p.contains(&0xffffffff));
            assert!(p.iter().any(|pixel| (1..=254).contains(&(pixel >> 24))));
            assert!(p.iter().all(|pixel| (pixel & 255) <= (pixel >> 24)));
        }
    }
}
