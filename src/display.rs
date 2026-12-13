//! Per-display previews. Only an explicit, timely confirmation writes user settings.
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    mem::size_of,
    ptr::{null, null_mut},
    sync::{Condvar, Mutex, MutexGuard},
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::Graphics::Gdi::*;

const PREVIEW: Duration = Duration::from_secs(15);

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
struct Mode {
    width: u32,
    height: u32,
    hz: u32,
}

impl Mode {
    fn read(dm: &DEVMODEW) -> Self {
        Self {
            width: dm.dmPelsWidth,
            height: dm.dmPelsHeight,
            hz: dm.dmDisplayFrequency,
        }
    }

    fn requested(data: &Value) -> Result<Self, String> {
        let number = |key: &str| {
            data[key]
                .as_u64()
                .and_then(|n| n.try_into().ok())
                .ok_or("显示模式参数无效")
        };
        Ok(Self {
            width: number("width")?,
            height: number("height")?,
            hz: number("hz")?,
        })
    }

    fn json(self) -> Value {
        json!({"width":self.width,"height":self.height,"hz":self.hz})
    }
}

fn text(s: &[u16]) -> String {
    String::from_utf16_lossy(s.split(|c| *c == 0).next().unwrap_or_default())
}

fn device(parent: *const u16, index: u32) -> Option<DISPLAY_DEVICEW> {
    let mut d = DISPLAY_DEVICEW {
        cb: size_of::<DISPLAY_DEVICEW>() as u32,
        ..Default::default()
    };
    (unsafe { EnumDisplayDevicesW(parent, index, &mut d, 0) } != 0).then_some(d)
}

fn settings(name: &[u16; 32], index: u32) -> Option<DEVMODEW> {
    let mut dm = DEVMODEW {
        dmSize: size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };
    (unsafe { EnumDisplaySettingsExW(name.as_ptr(), index, &mut dm, 0) } != 0).then_some(dm)
}

struct Display {
    adapter: DISPLAY_DEVICEW,
    id: String,
    name: String,
    identity: String,
    current: DEVMODEW,
}

fn adapters() -> impl Iterator<Item = DISPLAY_DEVICEW> {
    (0..).map_while(|i| device(null(), i)).filter(|a| {
        a.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP != 0
            && a.StateFlags & DISPLAY_DEVICE_MIRRORING_DRIVER == 0
    })
}

fn displays() -> impl Iterator<Item = Display> {
    adapters().filter_map(|adapter| {
        let current = settings(&adapter.DeviceName, ENUM_CURRENT_SETTINGS)?;
        let id = text(&adapter.DeviceName);
        let orientation = unsafe { current.Anonymous1.Anonymous2.dmDisplayOrientation };
        let mut identity = format!("{}|{orientation}", text(&adapter.DeviceKey));
        let mut monitors = Vec::new();
        // A mirrored group has one Windows display source and changes mode as a unit.
        for m in (0..).map_while(|i| device(adapter.DeviceName.as_ptr(), i)) {
            if m.StateFlags & DISPLAY_DEVICE_ACTIVE != 0 {
                identity.push('|');
                identity.push_str(&text(&m.DeviceID));
                monitors.push(text(&m.DeviceString));
            }
        }
        let name = if monitors.is_empty() {
            text(&adapter.DeviceString)
        } else {
            monitors.join(" + ")
        };
        Some(Display {
            adapter,
            id,
            name,
            identity,
            current,
        })
    })
}

impl Display {
    fn modes(&self) -> BTreeSet<Mode> {
        // Flags 0 exclude raw modes and rotations other than the current one.
        let mut modes = BTreeSet::from([Mode::read(&self.current)]);
        for dm in (0..).map_while(|i| settings(&self.adapter.DeviceName, i)) {
            if dm.dmBitsPerPel == self.current.dmBitsPerPel
                && dm.dmPelsWidth > 0
                && dm.dmPelsHeight > 0
                && unsafe {
                    (dm.Anonymous2.dmDisplayFlags ^ self.current.Anonymous2.dmDisplayFlags)
                        & DM_INTERLACED
                        == 0
                }
            {
                modes.insert(Mode::read(&dm));
            }
        }
        modes
    }

    fn json(&self) -> Value {
        let pos = unsafe { self.current.Anonymous1.Anonymous2.dmPosition };
        json!({
            "id":self.id,"name":self.name,
            "primary":self.adapter.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE != 0,
            "x":pos.x,"y":pos.y,"current":Mode::read(&self.current).json(),
            "modes":self.modes().into_iter().rev().map(Mode::json).collect::<Vec<_>>()
        })
    }

    fn change(&self, mode: Mode, flags: CDS_TYPE) -> Result<(), String> {
        // Preserve orientation, desktop position, scaling and colour depth.
        let mut dm = self.current;
        dm.dmDriverExtra = 0;
        dm.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;
        dm.dmPelsWidth = mode.width;
        dm.dmPelsHeight = mode.height;
        dm.dmDisplayFrequency = mode.hz;
        let result = unsafe {
            ChangeDisplaySettingsExW(
                self.adapter.DeviceName.as_ptr(),
                &dm,
                null_mut(),
                flags,
                null(),
            )
        };
        match result {
            DISP_CHANGE_SUCCESSFUL => Ok(()),
            // Windows has already stored the mode when it returns RESTART on update.
            DISP_CHANGE_RESTART if flags == CDS_UPDATEREGISTRY => Ok(()),
            DISP_CHANGE_RESTART => Err("此显示模式需要重启，无法安全预览".into()),
            DISP_CHANGE_BADMODE => Err("此显示器不支持所选分辨率或刷新率".into()),
            DISP_CHANGE_NOTUPDATED => Err("Windows 未能保存显示设置".into()),
            _ => Err(format!("Windows 无法应用显示模式（{result}）")),
        }
    }
}

struct Preview {
    id: String,
    identity: String,
    original: Mode,
    applied: Mode,
    token: u64,
    deadline: Instant,
    error: Option<String>,
}

impl Preview {
    fn plan(&self, keep: bool, now: Instant) -> Result<(Mode, CDS_TYPE), &'static str> {
        if !keep {
            Ok((self.original, 0))
        } else if now >= self.deadline {
            Err("预览已到期")
        } else {
            Ok((self.applied, CDS_UPDATEREGISTRY))
        }
    }

    fn json(&self) -> Value {
        let seconds = self
            .deadline
            .saturating_duration_since(Instant::now())
            .as_secs_f64()
            .ceil() as u64;
        json!({"id":self.id,"token":self.token,"seconds":seconds,"error":self.error})
    }
}

struct State {
    pending: Option<Preview>,
    serial: u64,
    stopping: bool,
    timer_started: bool,
}

static STATE: Mutex<State> = Mutex::new(State {
    pending: None,
    serial: 0,
    stopping: false,
    timer_started: false,
});
static TIMER: Condvar = Condvar::new();

fn lock() -> MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

impl State {
    fn preview(&mut self, data: &Value) -> Result<(), String> {
        if self.pending.is_some() {
            return Err("请先保留或还原上一次更改".into());
        }
        let display = displays()
            .find(|d| data["id"] == d.id)
            .ok_or("显示器已断开")?;
        let original = Mode::read(&display.current);
        let requested = Mode::requested(data)?;
        if original == requested {
            return Ok(());
        }
        if !display.modes().contains(&requested) {
            return Err("所选显示模式不在 Windows 支持的列表中".into());
        }
        display.change(requested, CDS_TEST)?;
        // Start the independent watchdog before making even a temporary change.
        if !self.timer_started {
            thread::Builder::new()
                .name("display-rollback".into())
                .spawn(watchdog)
                .map_err(|_| "无法创建还原计时器，显示设置未更改")?;
            self.timer_started = true;
        }
        display.change(requested, 0)?;
        self.serial += 1;
        let applied = settings(&display.adapter.DeviceName, ENUM_CURRENT_SETTINGS)
            .map(|dm| Mode::read(&dm))
            .unwrap_or(requested);
        self.pending = Some(Preview {
            id: display.id,
            identity: display.identity,
            original,
            applied,
            token: self.serial,
            deadline: Instant::now() + PREVIEW,
            error: None,
        });
        TIMER.notify_one();
        if applied.width != requested.width
            || applied.height != requested.height
            || (requested.hz > 1 && applied.hz.abs_diff(requested.hz) > 1)
        {
            self.finish(false)?;
            return Err("驱动未应用所选显示模式，已取消预览".into());
        }
        Ok(())
    }

    fn finish(&mut self, keep: bool) -> Result<(), String> {
        let Some(p) = self.pending.as_mut() else {
            return Ok(());
        };
        if !keep {
            p.deadline = Instant::now();
            TIMER.notify_one();
        }
        let Some(d) = displays().find(|d| d.id == p.id) else {
            if !adapters().any(|a| text(&a.DeviceName) == p.id) {
                self.pending = None;
                return Err("显示器已断开，预览已取消".into());
            }
            p.error = Some("暂时无法访问显示器，将重试还原".into());
            return Err("暂时无法访问显示器".into());
        };
        // Never overwrite another monitor's configuration or a later external change.
        if d.identity != p.identity || Mode::read(&d.current) != p.applied {
            self.pending = None;
            return Err("显示器或显示模式已在外部更改，预览已取消".into());
        }
        let (mode, flags) = p.plan(keep, Instant::now())?;
        if let Err(e) = d.change(mode, flags) {
            p.error = Some(e.clone());
            return Err(e);
        }
        self.pending = None;
        TIMER.notify_one();
        Ok(())
    }
}

fn watchdog() {
    let mut state = lock();
    while !state.stopping {
        let Some(p) = state.pending.as_ref() else {
            state = TIMER.wait(state).unwrap_or_else(|e| e.into_inner());
            continue;
        };
        let mut delay = p.deadline.saturating_duration_since(Instant::now());
        if delay.is_zero() {
            let _ = state.finish(false);
            // A driver can be temporarily unavailable while the desktop reconfigures.
            delay = Duration::from_secs(1);
        }
        state = TIMER
            .wait_timeout(state, delay)
            .unwrap_or_else(|e| e.into_inner())
            .0;
    }
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    let mut state = lock();
    if state.stopping {
        return Err("正在退出".into());
    }
    match action {
        "display.list" => {}
        "display.preview" => state.preview(data)?,
        "display.keep" | "display.revert" => {
            let p = state.pending.as_ref().ok_or("预览已结束")?;
            if data["token"].as_u64() != Some(p.token) {
                return Err("预览已更新".into());
            }
            state.finish(action == "display.keep")?;
        }
        _ => return Err("未知的显示操作".into()),
    }
    let mut list: Vec<_> = displays().map(|d| d.json()).collect();
    list.sort_by_key(|d| d["primary"] != true);
    Ok(json!({"displays":list,"pending":state.pending.as_ref().map(Preview::json)}))
}

pub fn shutdown() {
    let mut state = lock();
    state.stopping = true;
    let _ = state.finish(false);
    TIMER.notify_all();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_timely_confirmation_can_persist_the_preview() {
        let now = Instant::now();
        let original = Mode {
            width: 1920,
            height: 1080,
            hz: 60,
        };
        let applied = Mode {
            hz: 120,
            ..original
        };
        let p = Preview {
            id: "test".into(),
            identity: "test".into(),
            original,
            applied,
            token: 7,
            deadline: now + PREVIEW,
            error: None,
        };
        assert_eq!(p.plan(true, now), Ok((applied, CDS_UPDATEREGISTRY)));
        assert_eq!(p.plan(false, now), Ok((original, 0)));
        assert!(p.plan(true, now + Duration::from_secs(15)).is_err());
        assert_eq!(
            p.plan(false, now + Duration::from_secs(16)),
            Ok((original, 0))
        );
    }

    #[test]
    fn validate_mode_numbers() {
        let mode = Mode {
            width: 1920,
            height: 1080,
            hz: 60,
        };
        assert_eq!(Mode::requested(&mode.json()), Ok(mode));
        for hz in [
            json!(-1),
            json!(60.5),
            json!(1_u64 << 32),
            json!("60"),
            Value::Null,
        ] {
            assert!(Mode::requested(&json!({"width":1920,"height":1080,"hz":hz})).is_err());
        }
    }

    #[test]
    fn read_only_display_list() {
        let result = handle("display.list", &Value::Null).unwrap();
        assert!(result["pending"].is_null());
        for d in result["displays"].as_array().unwrap() {
            let modes = d["modes"].as_array().unwrap();
            assert!(modes.contains(&d["current"]));
            assert!(d["id"].as_str().is_some_and(|id| !id.is_empty()));
            println!(
                "{} × {} / {} Hz, {} modes",
                d["current"]["width"],
                d["current"]["height"],
                d["current"]["hz"],
                modes.len()
            );
        }
    }
}
