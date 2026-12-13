//! Hardware brightness on a worker thread. DDC/CI controls external monitors,
//! with the Windows WMI brightness provider for internal panels.
use serde_json::{json, Value};
use std::{
    ptr::{null, null_mut},
    sync::Mutex,
};
use windows::{
    core::{w, BSTR, PCWSTR},
    Win32::System::{Com::*, Variant::VARIANT, Wmi::*},
};
use windows_sys::Win32::{
    Devices::Display::{
        DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR,
        GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR,
    },
    Foundation::{HANDLE, RECT},
    Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR},
};

static HARDWARE: Mutex<()> = Mutex::new(());

fn request(action: &str, data: &Value) -> Result<Option<u32>, String> {
    match action {
        "brightness.get" => Ok(None),
        "brightness.set" => data["level"]
            .as_f64()
            .filter(|n| (0.0..=100.0).contains(n))
            .map(|n| Some(n.round() as u32))
            .ok_or_else(|| "亮度必须在 0 到 100 之间".into()),
        _ => Err("未知的亮度操作".into()),
    }
}

#[derive(Clone, Copy)]
struct Range {
    min: u32,
    max: u32,
}

impl Range {
    fn percent(self, raw: u32) -> Option<u32> {
        if self.max <= self.min || !(self.min..=self.max).contains(&raw) {
            return None;
        }
        let span = u64::from(self.max - self.min);
        Some(((u64::from(raw - self.min) * 100 + span / 2) / span) as u32)
    }
    fn raw(self, percent: u32) -> u32 {
        self.min + ((u64::from(self.max - self.min) * u64::from(percent) + 50) / 100) as u32
    }
}

#[derive(Default)]
struct Report {
    detected: usize,
    ddc: usize,
    wmi: usize,
    sum: u64,
}

impl Report {
    fn json(&self) -> Result<Value, String> {
        let devices = self.ddc + self.wmi;
        if devices == 0 {
            return Err("无法使用硬件亮度控制。可在显示器菜单中检查 DDC/CI 开关。".into());
        }
        Ok(json!({
            "level":(self.sum + devices as u64/2)/devices as u64,
            "devices":devices,"ddc":self.ddc,"wmi":self.wmi,
            "failed":self.detected.saturating_sub(devices)
        }))
    }
}

struct Physical(Vec<PHYSICAL_MONITOR>);
impl Drop for Physical {
    fn drop(&mut self) {
        unsafe {
            DestroyPhysicalMonitors(self.0.len() as u32, self.0.as_ptr());
        }
    }
}

fn physical(monitor: HMONITOR) -> Option<Physical> {
    let mut count = 0;
    if unsafe { GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, &mut count) } == 0
        || !(1..=256).contains(&count)
    {
        return None;
    }
    let mut list = vec![PHYSICAL_MONITOR::default(); count as usize];
    if unsafe { GetPhysicalMonitorsFromHMONITOR(monitor, count, list.as_mut_ptr()) } == 0 {
        return None;
    }
    Some(Physical(list))
}

fn ddc_read(handle: HANDLE) -> Option<(Range, u32)> {
    let (mut min, mut current, mut max) = (0, 0, 0);
    if unsafe { GetMonitorBrightness(handle, &mut min, &mut current, &mut max) } == 0 {
        return None;
    }
    let range = Range { min, max };
    range.percent(current)?;
    Some((range, current))
}

fn ddc_control(handle: HANDLE, desired: Option<u32>) -> Option<u32> {
    let (range, current) = ddc_read(handle)?;
    let Some(level) = desired else {
        return range.percent(current);
    };
    let raw = range.raw(level);
    if current != raw {
        if unsafe { SetMonitorBrightness(handle, raw) } == 0 {
            return None;
        }
        if let Some((updated, value)) = ddc_read(handle) {
            return updated.percent(value);
        }
    }
    range.percent(raw)
}

fn external(desired: Option<u32>, report: &mut Report) {
    unsafe extern "system" fn collect(h: HMONITOR, _: HDC, _: *mut RECT, data: isize) -> i32 {
        (*(data as *mut Vec<HMONITOR>)).push(h);
        1
    }
    let mut screens: Vec<HMONITOR> = Vec::new();
    unsafe {
        EnumDisplayMonitors(
            null_mut(),
            null(),
            Some(collect),
            (&mut screens as *mut Vec<HMONITOR>) as isize,
        );
    }
    for screen in screens {
        let Some(list) = physical(screen) else {
            report.detected += 1;
            continue;
        };
        report.detected += list.0.len();
        for monitor in &list.0 {
            if let Some(level) = ddc_control(monitor.hPhysicalMonitor, desired) {
                report.ddc += 1;
                report.sum += u64::from(level);
            }
        }
    }
}

fn connect() -> windows::core::Result<IWbemServices> {
    // Local ROOT\WMI only. Use the current desktop user's identity and limit
    // the proxy settings to this connection rather than altering COM globally.
    const RPC_C_AUTHN_WINNT: u32 = 10;
    const RPC_C_AUTHZ_NONE: u32 = 0;
    let empty = BSTR::new();
    unsafe {
        let locator: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)?;
        let service = locator.ConnectServer(
            &BSTR::from(r"ROOT\WMI"),
            &empty,
            &empty,
            &empty,
            WBEM_FLAG_CONNECT_USE_MAX_WAIT.0,
            &empty,
            None,
        )?;
        CoSetProxyBlanket(
            &service,
            RPC_C_AUTHN_WINNT,
            RPC_C_AUTHZ_NONE,
            PCWSTR::null(),
            RPC_C_AUTHN_LEVEL_CALL,
            RPC_C_IMP_LEVEL_IMPERSONATE,
            None,
            EOAC_NONE,
        )?;
        Ok(service)
    }
}

fn query(service: &IWbemServices, statement: &str) -> Vec<IWbemClassObject> {
    let mut result = Vec::new();
    let Ok(items) = (unsafe {
        service.ExecQuery(
            &BSTR::from("WQL"),
            &BSTR::from(statement),
            // __RELPATH is needed for WmiSetBrightness on each panel instance.
            WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY | WBEM_FLAG_ENSURE_LOCATABLE,
            None,
        )
    }) else {
        return result;
    };
    loop {
        let mut item = [None];
        let mut count = 0;
        let status = unsafe { items.Next(1500, &mut item, &mut count) };
        if status.is_err() || count == 0 {
            break;
        }
        if let Some(obj) = item[0].take() {
            result.push(obj);
        }
    }
    result
}

fn property(obj: &IWbemClassObject, key: PCWSTR) -> Option<VARIANT> {
    let mut value = VARIANT::default();
    unsafe {
        obj.Get(key, 0, &mut value, None, None).ok()?;
    }
    Some(value)
}

fn instance(obj: &IWbemClassObject) -> Option<BSTR> {
    BSTR::try_from(&property(obj, w!("InstanceName"))?).ok()
}

fn panels(service: &IWbemServices) -> Vec<(BSTR, u32)> {
    query(
        service,
        "SELECT * FROM WmiMonitorBrightness WHERE Active = TRUE",
    )
    .iter()
    .filter_map(|obj| {
        let level = u32::try_from(&property(obj, w!("CurrentBrightness"))?).ok()?;
        (level <= 100).then_some((instance(obj)?, level))
    })
    .collect()
}

fn wmi_set(service: &IWbemServices, method: &IWbemClassObject, level: u32) -> Option<()> {
    let path = BSTR::try_from(&property(method, w!("__RELPATH"))?).ok()?;
    let mut class = None;
    let mut signature = None;
    let mut output = None;
    let sync = WBEM_FLAG_RETURN_WBEM_COMPLETE;
    unsafe {
        service
            .GetObject(
                &BSTR::from("WmiMonitorBrightnessMethods"),
                sync,
                None,
                Some(&mut class),
                None,
            )
            .ok()?;
        class?
            .GetMethod(w!("WmiSetBrightness"), 0, &mut signature, null_mut())
            .ok()?;
        let input = signature?.SpawnInstance(0).ok()?;
        input.Put(w!("Timeout"), 0, &VARIANT::from(0_i32), 0).ok()?;
        input
            .Put(w!("Brightness"), 0, &VARIANT::from(level as u8), 0)
            .ok()?;
        service
            .ExecMethod(
                &path,
                &BSTR::from("WmiSetBrightness"),
                sync,
                None,
                &input,
                Some(&mut output),
                None,
            )
            .ok()?;
    }
    let status = u32::try_from(&property(&output?, w!("ReturnValue"))?).ok()?;
    (status == 0).then_some(())
}

fn internal(desired: Option<u32>, report: &mut Report) {
    let _apartment = crate::system::Apartment::new();
    let Ok(service) = connect() else {
        return;
    };
    let readings = panels(&service);
    if readings.is_empty() {
        return;
    }
    report.detected = report.detected.max(report.ddc + readings.len());
    let methods = if desired.is_some() {
        query(
            &service,
            "SELECT * FROM WmiMonitorBrightnessMethods WHERE Active = TRUE",
        )
    } else {
        Vec::new()
    };
    for (name, current) in readings {
        let mut actual = current;
        if let Some(level) = desired.filter(|n| *n != current) {
            let Some(method) = methods.iter().find(|m| instance(m).as_ref() == Some(&name)) else {
                continue;
            };
            if wmi_set(&service, method, level).is_none() {
                continue;
            }
            actual = panels(&service)
                .into_iter()
                .find(|(id, _)| id == &name)
                .map(|(_, n)| n)
                .unwrap_or(level);
        }
        report.wmi += 1;
        report.sum += u64::from(actual);
    }
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    let desired = request(action, data)?;
    let _guard = HARDWARE.lock().unwrap_or_else(|e| e.into_inner());
    let mut report = Report::default();
    external(desired, &mut report);
    // If every physical monitor already accepted DDC/CI, avoid a second write.
    if report.ddc == 0 || report.ddc < report.detected {
        internal(desired, &mut report);
    }
    report.json()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_valid_explicit_set_can_write() {
        assert_eq!(request("brightness.get", &json!({"level":0})), Ok(None));
        assert_eq!(
            request("brightness.set", &json!({"level":61.8})),
            Ok(Some(62))
        );
        for value in [json!(-1), json!(101), json!("1"), Value::Null] {
            assert!(request("brightness.set", &json!({"level":value})).is_err());
        }
    }

    #[test]
    fn normalize_unequal_monitor_ranges() {
        let range = Range { min: 20, max: 220 };
        for percentage in 0..=100 {
            assert_eq!(range.percent(range.raw(percentage)), Some(percentage));
        }
        assert_eq!(range.percent(19), None);
        assert_eq!(Range { min: 0, max: 0 }.percent(0), None);
        assert_eq!(
            Range {
                min: 0,
                max: u32::MAX
            }
            .raw(100),
            u32::MAX
        );
        let report = Report {
            detected: 3,
            ddc: 1,
            wmi: 1,
            sum: 131,
        }
        .json()
        .unwrap();
        assert_eq!(report["level"], 66);
        assert_eq!(report["failed"], 1);
        assert!(Report::default().json().is_err());
    }

    #[test]
    #[ignore = "read-only hardware check for a Windows workstation"]
    fn inspect_hardware() {
        println!("{:?}", handle("brightness.get", &Value::Null));
    }
}
