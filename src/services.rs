//! Explicit system handoffs and a read-only Windows boot summary.
//! No device discovery, account access, firmware modification or disk writes.
use serde_json::{json, Value};
use std::ptr::{null, null_mut};
use windows_sys::{
    w,
    Win32::{
        Storage::FileSystem::GetDiskFreeSpaceExW,
        System::{Registry::*, SystemInformation::*},
        UI::{
            Shell::ShellExecuteW,
            WindowsAndMessaging::{GetSystemMetrics, SM_CLEANBOOT, SW_SHOWNORMAL},
        },
    },
};

type Reply = Result<Value, String>;

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

fn registry_string(key: &str, name: &str) -> Option<String> {
    let mut buffer = [0u16; 256];
    let mut len = std::mem::size_of_val(&buffer) as u32;
    let err = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            wide(key).as_ptr(),
            wide(name).as_ptr(),
            RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY,
            null_mut(),
            buffer.as_mut_ptr().cast(),
            &mut len,
        )
    };
    if err != 0 {
        return None;
    }
    let n = buffer.iter().position(|v| *v == 0).unwrap_or(buffer.len());
    let text = String::from_utf16_lossy(&buffer[..n]).trim().to_owned();
    (!text.is_empty()).then_some(text)
}

fn secure_boot() -> Option<bool> {
    let mut data = 0u32;
    let mut size = 4;
    let err = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            w!(r"SYSTEM\CurrentControlSet\Control\SecureBoot\State"),
            w!("UEFISecureBootEnabled"),
            RRF_RT_REG_DWORD | RRF_SUBKEY_WOW6464KEY,
            null_mut(),
            (&mut data as *mut u32).cast(),
            &mut size,
        )
    };
    (err == 0 && size == 4 && data <= 1).then_some(data == 1)
}

fn windows_drive() -> Option<Value> {
    let mut directory = [0u16; 512];
    let n =
        unsafe { GetWindowsDirectoryW(directory.as_mut_ptr(), directory.len() as u32) } as usize;
    if n < 3 || n >= directory.len() || directory[1] != b':' as u16 {
        return None;
    }
    let mut free = 0u64;
    let mut total = 0u64;
    let ok = unsafe { GetDiskFreeSpaceExW(directory.as_ptr(), &mut free, &mut total, null_mut()) };
    (ok != 0).then(
        || json!({"volume":String::from_utf16_lossy(&directory[..2]),"free":free,"total":total}),
    )
}

fn summary() -> Value {
    const BIOS: &str = r"HARDWARE\DESCRIPTION\System\BIOS";
    let mut firmware = 0;
    let mut memory = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    let mut system = SYSTEM_INFO::default();
    unsafe {
        GetNativeSystemInfo(&mut system);
    }
    let arch = match unsafe { system.Anonymous.Anonymous.wProcessorArchitecture } {
        PROCESSOR_ARCHITECTURE_AMD64 => "x64",
        PROCESSOR_ARCHITECTURE_INTEL => "x86",
        PROCESSOR_ARCHITECTURE_ARM64 => "ARM64",
        _ => "未知",
    };
    let mode = if unsafe { GetFirmwareType(&mut firmware) } == 0 {
        None
    } else if firmware == FirmwareTypeUefi {
        Some("UEFI")
    } else if firmware == FirmwareTypeBios {
        Some("BIOS")
    } else {
        None
    };
    let ram = (unsafe { GlobalMemoryStatusEx(&mut memory) } != 0).then_some(memory.ullTotalPhys);
    let boot = match unsafe { GetSystemMetrics(SM_CLEANBOOT) } {
        0 => "正常启动",
        1 => "安全模式",
        2 => "带网络的安全模式",
        _ => "未知",
    };
    json!({
        "firmware":mode,"secure":secure_boot(),"arch":arch,"ram":ram,
        "drive":windows_drive(),"boot":boot,
        "maker":registry_string(BIOS,"SystemManufacturer"),
        "model":registry_string(BIOS,"SystemProductName"),
        "cpuVendor":registry_string(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0","VendorIdentifier"),
    })
}

fn checked_web(raw: &str, meeting: bool) -> Result<String, String> {
    let invalid = "请输入有效的 HTTPS 地址，不要包含账户或密码";
    if raw.len() > 4096
        || raw.contains(['\\', '"', '<', '>'])
        || raw.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(invalid.into());
    }
    let parsed = url::Url::parse(raw).map_err(|_| invalid)?;
    let host = parsed.host_str().ok_or(invalid)?;
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || host.trim_end_matches('.') == "luma.localhost"
        || host.is_empty()
    {
        return Err(invalid.into());
    }
    if meeting {
        let known = [
            "facetime.apple.com",
            "meet.google.com",
            "meeting.tencent.com",
            "teams.microsoft.com",
            "teams.live.com",
            "webex.com",
            "zoom.us",
            "zoom.com",
        ];
        if parsed.port().is_some()
            || !known
                .iter()
                .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
        {
            return Err("不支持此会议服务，请核对链接".into());
        }
    } else if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("请填写不含查询参数、片段和访问令牌的控制面板地址".into());
    }
    Ok(parsed.to_string())
}

fn target(data: &Value) -> Result<String, String> {
    if data["confirmed"] != true {
        return Err("请先确认打开".into());
    }
    let text = || data["url"].as_str().unwrap_or_default();
    let value=match data["target"].as_str(){
        Some("phoneLink")=>r"shell:AppsFolder\Microsoft.YourPhone_8wekyb3d8bbwe!App",
        Some("quickAssist")=>r"shell:AppsFolder\MicrosoftCorporationII.QuickAssist_8wekyb3d8bbwe!App",
        Some("project")=>"ms-settings:project",
        Some("bluetooth")=>"ms-settings:bluetooth",
        Some("camera")=>"ms-settings:privacy-webcam",
        Some("faceHelp")=>"https://support.apple.com/zh-cn/109364",
        Some("mirrorHelp")=>"https://support.apple.com/zh-cn/120421",
        Some("linkHelp")=>"https://support.microsoft.com/zh-cn/windows/apps/phonelink/phone-link-requirements-and-setup",
        Some("bootHelp")=>"https://support.apple.com/zh-cn/102622",
        Some("find")=>"https://account.microsoft.com/devices",
        Some("findHelp")=>"https://support.microsoft.com/en-us/accounts-billing/security/find-and-lock-a-lost-windows-device",
        Some("assistHelp")=>"https://support.microsoft.com/zh-cn/windows/apps/solve-pc-problems-remotely-using-quick-assist",
        Some("home")=>return checked_web(text(),false),
        Some("meeting")=>return checked_web(text(),true),
        Some("call")=>{
            let number=data["number"].as_str().unwrap_or_default();
            let digits=number.strip_prefix('+').unwrap_or(number);
            if !(3..=20).contains(&digits.len())||!digits.bytes().all(|c|c.is_ascii_digit()){
                return Err("请检查电话号码".into());
            }
            return Ok(format!("tel:{number}"));
        }
        _=>return Err("此服务不可用".into()),
    };
    Ok(value.into())
}

pub fn handle(action: &str, data: &Value) -> Reply {
    match action {
        "service.boot" => Ok(summary()),
        "service.open" => {
            let uri = target(data)?;
            let _com = crate::system::Apartment::new();
            let rc = unsafe {
                ShellExecuteW(
                    null_mut(),
                    w!("open"),
                    wide(&uri).as_ptr(),
                    null(),
                    null(),
                    SW_SHOWNORMAL,
                )
            };
            if rc as isize <= 32 {
                return Err("Windows 未能打开，请检查应用是否已安装及默认应用设置".into());
            }
            Ok(Value::Null)
        }
        _ => Err("未知服务入口".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_confirmed_calls_and_named_entries() {
        assert!(target(&json!({"target":"phoneLink"})).is_err());
        assert!(target(&json!({"target":"calc.exe","confirmed":true})).is_err());
        assert_eq!(
            target(&json!({"target":"call","confirmed":true,"number":"+123456"})).unwrap(),
            "tel:+123456"
        );
        for bad in [
            "",
            "9",
            "12\n34",
            "sms:123",
            ";pause",
            "++0123",
            "123*45#",
            "123?body=1",
        ] {
            assert!(target(&json!({"target":"call","confirmed":true,"number":bad})).is_err());
        }
    }
    #[test]
    fn check_https_links_without_opening_anything() {
        assert!(checked_web("https://facetime.apple.com/join#v=1", true).is_ok());
        assert!(checked_web("https://eu.zoom.us/j/42", true).is_ok());
        assert!(checked_web("https://panel.local:8443/room", false).is_ok());
        for bad in [
            "http://panel.local",
            "https://name:p@panel.local",
            "file:///f",
            "https://luma.localhost",
            "https://panel.local/?token=0",
            "https://panel.local/#s",
        ] {
            assert!(checked_web(bad, false).is_err());
        }
        for bad in [
            "https://facetime.apple.com.fake.test",
            "https://notzoom.us",
            "https://zoom.us:8080/a",
            "https://meet.google.com/\"",
        ] {
            assert!(checked_web(bad, true).is_err());
        }
    }
}
