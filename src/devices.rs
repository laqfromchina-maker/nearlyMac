//! Device settings. The three read actions ignore the payload. Every write has
//! a separate entry point, validates one setting, and returns a fresh snapshot.
use serde_json::{json, Value};
use std::{
    ptr::{null, null_mut},
    sync::Mutex,
};
use windows::{
    core::PWSTR,
    Win32::{
        Devices::FunctionDiscovery::PKEY_Device_FriendlyName,
        Media::Audio::{
            eCapture, eMultimedia, eRender, EDataFlow, Endpoints::IAudioEndpointVolume, IMMDevice,
            IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
        },
        System::Com::{
            CoCreateInstance, CoTaskMemFree,
            StructuredStorage::{PropVariantClear, PropVariantToStringAlloc},
            CLSCTX_ALL, STGM_READ,
        },
    },
};
use windows_sys::{
    core::GUID,
    Win32::{
        Foundation::LocalFree,
        System::{
            Power::*,
            SystemServices::{
                GUID_SLEEP_SUBGROUP, GUID_STANDBY_TIMEOUT, GUID_VIDEO_POWERDOWN_TIMEOUT,
                GUID_VIDEO_SUBGROUP,
            },
        },
        UI::WindowsAndMessaging::*,
    },
};

type Reply = Result<Value, String>;
const INVALID: &str = "设置值无效";

fn integer(value: &Value) -> Result<u32, String> {
    value
        .as_u64()
        .and_then(|v| v.try_into().ok())
        .ok_or_else(|| INVALID.into())
}

fn input_value(action: SYSTEM_PARAMETERS_INFO_ACTION) -> Option<u32> {
    let mut value = 0u32;
    let ok = unsafe { SystemParametersInfoW(action, 0, (&mut value as *mut u32).cast(), 0) };
    (ok != 0).then_some(value)
}

fn input() -> Value {
    json!({
        "repeat": input_value(SPI_GETKEYBOARDSPEED),
        "delay": input_value(SPI_GETKEYBOARDDELAY),
        "pointer": input_value(SPI_GETMOUSESPEED),
        "wheel": input_value(SPI_GETWHEELSCROLLLINES)
    })
}

fn input_change(data: &Value) -> Result<(SYSTEM_PARAMETERS_INFO_ACTION, u32), String> {
    let v = integer(&data["value"])?;
    let action = match data["key"].as_str() {
        Some("repeat") if v <= 31 => SPI_SETKEYBOARDSPEED,
        Some("delay") if v <= 3 => SPI_SETKEYBOARDDELAY,
        Some("pointer") if (1..=20).contains(&v) => SPI_SETMOUSESPEED,
        // WHEEL_PAGESCROLL is UINT_MAX. Preserve a value of zero (disabled).
        Some("wheel") if v <= 100 || v == u32::MAX => SPI_SETWHEELSCROLLLINES,
        _ => return Err(INVALID.into()),
    };
    Ok((action, v))
}

fn set_input(data: &Value) -> Reply {
    let (action, v) = input_change(data)?;
    // SPI_SETMOUSESPEED takes an integer in pvParam, not an address.
    let (param, pointer) = if action == SPI_SETMOUSESPEED {
        (0, v as usize as *mut _)
    } else {
        (v, null_mut())
    };
    if unsafe {
        SystemParametersInfoW(action, param, pointer, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)
    } == 0
    {
        return Err("Windows 未能应用这项输入设置".into());
    }
    let snapshot = input();
    if snapshot[data["key"].as_str().unwrap()] != v {
        return Err("Windows 未接受这个值，请检查设备或系统策略".into());
    }
    Ok(snapshot)
}

fn plan_id(g: &GUID) -> String {
    format!(
        "{:08x}{:04x}{:04x}{:016x}",
        g.data1,
        g.data2,
        g.data3,
        u64::from_be_bytes(g.data4)
    )
}

fn active_plan() -> Result<GUID, String> {
    unsafe {
        let mut ptr = null_mut();
        if PowerGetActiveScheme(null_mut(), &mut ptr) != 0 || ptr.is_null() {
            return Err("无法读取当前电源计划".into());
        }
        let plan = *ptr;
        LocalFree(ptr.cast());
        Ok(plan)
    }
}

fn plan_name(plan: &GUID) -> String {
    let mut buffer = [0u16; 512];
    let mut size = size_of_val(&buffer) as u32;
    let code = unsafe {
        PowerReadFriendlyName(
            null_mut(),
            plan,
            null(),
            null(),
            buffer.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if code == 0 {
        let end = buffer.iter().position(|&w| w == 0).unwrap_or(buffer.len());
        if end > 0 {
            return String::from_utf16_lossy(&buffer[..end]);
        }
    }
    format!("电源计划 {}", &plan_id(plan)[..8])
}

fn plans() -> Vec<GUID> {
    let mut items = Vec::new();
    for i in 0..256 {
        let mut guid = GUID::default();
        let mut size = size_of::<GUID>() as u32;
        let code = unsafe {
            PowerEnumerate(
                null_mut(),
                null(),
                null(),
                ACCESS_SCHEME,
                i,
                (&mut guid as *mut GUID).cast(),
                &mut size,
            )
        };
        if code != 0 || size as usize != size_of::<GUID>() {
            break;
        }
        items.push(guid);
    }
    items
}

#[derive(Clone, Copy)]
struct Timeout {
    key: &'static str,
    ac: bool,
    group: GUID,
    setting: GUID,
}

const TIMEOUTS: [Timeout; 4] = [
    Timeout {
        key: "acScreen",
        ac: true,
        group: GUID_VIDEO_SUBGROUP,
        setting: GUID_VIDEO_POWERDOWN_TIMEOUT,
    },
    Timeout {
        key: "dcScreen",
        ac: false,
        group: GUID_VIDEO_SUBGROUP,
        setting: GUID_VIDEO_POWERDOWN_TIMEOUT,
    },
    Timeout {
        key: "acSleep",
        ac: true,
        group: GUID_SLEEP_SUBGROUP,
        setting: GUID_STANDBY_TIMEOUT,
    },
    Timeout {
        key: "dcSleep",
        ac: false,
        group: GUID_SLEEP_SUBGROUP,
        setting: GUID_STANDBY_TIMEOUT,
    },
];

impl Timeout {
    fn read(self, plan: &GUID) -> Option<u32> {
        let mut value = 0;
        let read = if self.ac {
            PowerReadACValueIndex
        } else {
            PowerReadDCValueIndex
        };
        let result = unsafe { read(null_mut(), plan, &self.group, &self.setting, &mut value) };
        (result == 0).then_some(value)
    }

    fn write(self, plan: &GUID, seconds: u32) -> bool {
        let write = if self.ac {
            PowerWriteACValueIndex
        } else {
            PowerWriteDCValueIndex
        };
        unsafe { write(null_mut(), plan, &self.group, &self.setting, seconds) == 0 }
    }
}

fn battery_info(status: SYSTEM_POWER_STATUS) -> Value {
    let known = status.BatteryFlag != 255;
    let present = known && status.BatteryFlag & 128 == 0;
    json!({
        "present": known.then_some(present),
        "ac": (status.ACLineStatus <= 1).then_some(status.ACLineStatus == 1),
        "charging": present && status.BatteryFlag & 8 != 0,
        "percent": (present && status.BatteryLifePercent <= 100).then_some(status.BatteryLifePercent),
        "remaining": (present && status.ACLineStatus == 0 && status.BatteryLifeTime != u32::MAX).then_some(status.BatteryLifeTime),
        "saver": (status.SystemStatusFlag <= 1).then_some(status.SystemStatusFlag == 1)
    })
}

fn power() -> Value {
    let mut status = SYSTEM_POWER_STATUS::default();
    let battery = (unsafe { GetSystemPowerStatus(&mut status) } != 0).then(|| battery_info(status));
    let mut result = json!({"battery":battery, "plans":[]});
    if let Ok(plan) = active_plan() {
        let id = plan_id(&plan);
        let mut all = plans();
        if !all.iter().any(|g| plan_id(g) == id) {
            all.push(plan);
        }
        result["plans"] = Value::Array(
            all.iter()
                .map(|g| json!({"id":plan_id(g), "name":plan_name(g)}))
                .collect(),
        );
        result["active"] = Value::String(id);
        for item in TIMEOUTS {
            result[item.key] = json!(item.read(&plan));
        }
    }
    result
}

fn timeout_change(data: &Value) -> Result<(Timeout, u32), String> {
    let item = TIMEOUTS
        .into_iter()
        .find(|t| data["key"] == t.key)
        .ok_or(INVALID)?;
    let value = integer(&data["value"])?;
    if value > 86400 || value % 60 != 0 {
        return Err(INVALID.into());
    }
    Ok((item, value))
}

fn set_power(data: &Value) -> Reply {
    static LOCK: Mutex<()> = Mutex::new(());
    let _guard = LOCK.lock().map_err(|_| "无法修改电源计划")?;
    let plan = active_plan()?;
    let id = plan_id(&plan);
    if data["active"] != id {
        return Err("当前电源计划已改变，请检查新计划".into());
    }
    if data["key"] == "plan" {
        let target = plans()
            .into_iter()
            .find(|g| data["value"] == plan_id(g))
            .ok_or("找不到所选电源计划")?;
        if unsafe { PowerSetActiveScheme(null_mut(), &target) } != 0 {
            return Err("Windows 不允许切换到该电源计划".into());
        }
    } else {
        let (item, value) = timeout_change(data)?;
        let before = item.read(&plan).ok_or("这项电源设置不可用")?;
        if before == value {
            return Ok(power());
        }
        if !item.write(&plan, value) {
            return Err("Windows 不允许修改这项电源设置".into());
        }
        // Windows only applies a written timeout after reactivating the plan.
        // Never switch back to a plan changed by another app during this edit.
        if active_plan().map(|g| plan_id(&g)).ok() != Some(id)
            || unsafe { PowerSetActiveScheme(null_mut(), &plan) } != 0
        {
            if item.read(&plan) == Some(value) && item.write(&plan, before) {
                return Err("未能启用这项更改，已恢复原来的时长".into());
            }
            return Err("未能启用这项更改，请检查电源计划中的时长".into());
        }
    }
    let snapshot = power();
    let key = if data["key"] == "plan" {
        "active"
    } else {
        data["key"].as_str().unwrap()
    };
    if snapshot[key] != data["value"] {
        return Err("Windows 返回了不同的电源设置，请检查当前计划".into());
    }
    Ok(snapshot)
}

// IMMDevice::GetId and PropVariantToStringAlloc both return owned task memory.
unsafe fn take_string(s: PWSTR) -> Option<String> {
    if s.is_null() {
        return None;
    }
    let value = s.to_string().ok();
    CoTaskMemFree(Some(s.0.cast()));
    value.filter(|v| !v.is_empty())
}

fn endpoint_id(device: &IMMDevice) -> Option<String> {
    unsafe { take_string(device.GetId().ok()?) }
}

fn endpoint_name(device: &IMMDevice) -> Option<String> {
    unsafe {
        let store = device.OpenPropertyStore(STGM_READ).ok()?;
        let mut value = store.GetValue(&PKEY_Device_FriendlyName).ok()?;
        let text = PropVariantToStringAlloc(&value);
        let _ = PropVariantClear(&mut value);
        take_string(text.ok()?)
    }
}

fn endpoints(
    devices: &IMMDeviceEnumerator,
    flow: EDataFlow,
) -> windows::core::Result<Vec<(String, IMMDevice)>> {
    unsafe {
        let collection = devices.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE)?;
        let mut items = Vec::new();
        for i in 0..collection.GetCount()? {
            if let Ok(device) = collection.Item(i) {
                if let Some(id) = endpoint_id(&device) {
                    items.push((id, device));
                }
            }
        }
        Ok(items)
    }
}

fn audio_list(devices: &IMMDeviceEnumerator, flow: EDataFlow) -> windows::core::Result<Vec<Value>> {
    let default = unsafe { devices.GetDefaultAudioEndpoint(flow, eMultimedia) }
        .ok()
        .and_then(|d| endpoint_id(&d));
    let mut rows = Vec::new();
    for (id, device) in endpoints(devices, flow)? {
        let name = endpoint_name(&device).unwrap_or_else(|| format!("音频设备 {}", rows.len() + 1));
        let volume: Option<IAudioEndpointVolume> =
            unsafe { device.Activate(CLSCTX_ALL, None) }.ok();
        let level = volume
            .as_ref()
            .and_then(|v| unsafe { v.GetMasterVolumeLevelScalar().ok() })
            .map(|v| (v * 100.).round() as u32);
        let mute = volume
            .as_ref()
            .and_then(|v| unsafe { v.GetMute().ok() })
            .map(|v| v.as_bool());
        rows.push(json!({"id":id, "name":name, "default":default.as_ref() == Some(&id), "level":level, "mute":mute}));
    }
    rows.sort_by_key(|row| row["default"] != true);
    Ok(rows)
}

fn set_audio(devices: &IMMDeviceEnumerator, data: &Value) -> Result<(), String> {
    let flow = match data["flow"].as_str() {
        Some("input") => eCapture,
        Some("output") => eRender,
        _ => return Err(INVALID.into()),
    };
    // Re-enumerate to avoid changing a different device after a hotplug.
    let (_, device) = endpoints(devices, flow)
        .map_err(|_| "无法读取音频设备")?
        .into_iter()
        .find(|(id, _)| data["id"] == *id)
        .ok_or("音频设备已断开")?;
    unsafe {
        let volume: IAudioEndpointVolume = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|_| "该设备不支持音量调节")?;
        match data["key"].as_str() {
            Some("level") => {
                let level = integer(&data["value"])?;
                if level > 100 {
                    return Err(INVALID.into());
                }
                volume.SetMasterVolumeLevelScalar(level as f32 / 100., null())
            }
            Some("mute") => volume.SetMute(data["value"].as_bool().ok_or(INVALID)?, null()),
            _ => return Err(INVALID.into()),
        }
        .map_err(|_| "Windows 未能应用这项声音设置".to_owned())
    }
}

fn audio(change: Option<&Value>) -> Reply {
    let _com = crate::system::Apartment::new();
    let devices: IMMDeviceEnumerator =
        unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }
            .map_err(|_| "音频服务不可用")?;
    if let Some(data) = change {
        set_audio(&devices, data)?;
    }
    Ok(json!({
        "input":audio_list(&devices, eCapture).ok(),
        "output":audio_list(&devices, eRender).ok(),
    }))
}

pub fn handle(action: &str, data: &Value) -> Reply {
    match action {
        "devices.input" => Ok(input()),
        "devices.power" => Ok(power()),
        "devices.audio" => audio(None),
        "devices.input.set" => set_input(data),
        "devices.power.set" => set_power(data),
        "devices.audio.set" => audio(Some(data)),
        _ => Err("不支持的设备设置".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn input_changes_are_bounded_and_typed() {
        for (key, min, max) in [
            ("repeat", 0, 31),
            ("delay", 0, 3),
            ("pointer", 1, 20),
            ("wheel", 0, 100),
        ] {
            for value in [min, max] {
                assert!(input_change(&json!({"key":key, "value":value})).is_ok());
            }
            for value in [
                json!(-1),
                json!(max + 1),
                json!(1.5),
                json!("5"),
                Value::Null,
            ] {
                assert!(input_change(&json!({"key":key,"value":value})).is_err());
            }
        }
        assert!(input_change(&json!({"key":"pointer","value":0})).is_err());
        assert!(input_change(&json!({"key":"wheel","value":u32::MAX})).is_ok());
        assert!(input_change(&json!({"key":"bad","value":1})).is_err());
    }

    #[test]
    fn timeouts_only_accept_named_controls_and_whole_minutes() {
        for item in TIMEOUTS {
            for seconds in [0, 60, 3600, 86400] {
                let data = json!({"key":item.key,"value":seconds});
                assert_eq!(
                    timeout_change(&data).unwrap().0.ac,
                    item.key.starts_with("ac")
                );
            }
            for seconds in [-1, 1, 90, 86460] {
                assert!(timeout_change(&json!({"key":item.key,"value":seconds})).is_err());
            }
        }
        assert!(timeout_change(&json!({"key":"other","value":60})).is_err());
    }

    #[test]
    fn unknown_battery_is_distinct_from_a_desktop_without_one() {
        let mut status = SYSTEM_POWER_STATUS {
            BatteryFlag: 255,
            BatteryLifePercent: 255,
            BatteryLifeTime: u32::MAX,
            ACLineStatus: 255,
            ..Default::default()
        };
        let unknown = battery_info(status);
        for k in ["present", "percent", "remaining", "ac"] {
            assert!(unknown[k].is_null());
        }
        status.BatteryFlag = 128;
        assert_eq!(battery_info(status)["present"], false);
        status.BatteryFlag = 0;
        status.BatteryLifePercent = 0;
        status.BatteryLifeTime = 15;
        status.ACLineStatus = 0;
        assert_eq!(battery_info(status)["percent"], 0);
        assert_eq!(battery_info(status)["remaining"], 15);
        status.ACLineStatus = 1;
        status.BatteryFlag = 8;
        assert_eq!(battery_info(status)["charging"], true);
        assert!(battery_info(status)["remaining"].is_null());
    }
}
