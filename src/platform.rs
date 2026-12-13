//! OS-owned account and settings surfaces. No account password or token APIs.
use serde_json::{json, Value};
use std::ptr::{null, null_mut};
use windows_sys::{
    w,
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

fn page(key: &str) -> Option<&'static str> {
    Some(match key {
        "account" => "ms-settings:yourinfo",
        "accounts" => "ms-settings:emailandaccounts",
        "sync" => "ms-settings:sync",
        "signIn" => "ms-settings:signinoptions",
        "onedrive" => "https://onedrive.live.com/",
        "microsoft" => "https://account.microsoft.com/",
        "language" => "ms-settings:regionlanguage",
        "region" => "ms-settings:regionformatting",
        "lock" => "ms-settings:lockscreen",
        "backup" => "ms-settings:backup",
        "startup" => "ms-settings:startupapps",
        "focus" => "ms-settings:quiethours",
        "defaultApps" => "ms-settings:defaultapps",
        "clipboard" => "ms-settings:clipboard",
        "colors" => "ms-settings:colors",
        "touchpad" => "ms-settings:devices-touchpad",
        "security" => "ms-settings:windowsdefender",
        "camera" => "ms-settings:privacy-webcam",
        "microphone" => "ms-settings:privacy-microphone",
        "location" => "ms-settings:privacy-location",
        "vpn" => "ms-settings:network-vpn",
        "proxy" => "ms-settings:network-proxy",
        "data" => "ms-settings:datausage",
        "multitask" => "ms-settings:multitasking",
        _ => return None,
    })
}

fn contact(kind: &str, value: &str) -> Option<String> {
    if value.trim().is_empty() || value.len() > 254 {
        return None;
    }
    match kind {
        "mailto"
            if value.contains('@')
                && value
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "_.+-@".contains(c)) =>
        {
            Some(format!("mailto:{value}"))
        }
        "tel"
            if value.bytes().any(|b| b.is_ascii_digit())
                && value
                    .chars()
                    .all(|c| c.is_ascii_digit() || " +()-".contains(c)) =>
        {
            Some(format!("tel:{value}"))
        }
        _ => None,
    }
}

fn account() -> Value {
    let mut clouds = Vec::<Value>::new();
    for (var, name) in [
        ("OneDriveConsumer", "OneDrive · 个人"),
        ("OneDriveCommercial", "OneDrive · 工作或学校"),
        ("OneDrive", "OneDrive"),
    ] {
        if let Ok(path) = std::env::var(var) {
            if std::path::Path::new(&path).is_dir() && !clouds.iter().any(|v| v["path"] == path) {
                clouds.push(json!({"name":name,"path":path}));
            }
        }
    }
    json!({"user":std::env::var("USERNAME").unwrap_or_default(),"clouds":clouds})
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    let target = match action {
        "account" => return Ok(account()),
        "preferences" => page(data["id"].as_str().unwrap_or_default())
            .ok_or("未知设置项")?
            .to_owned(),
        "contact" => contact(
            data["type"].as_str().unwrap_or_default(),
            data["value"].as_str().unwrap_or_default(),
        )
        .ok_or("请检查邮件地址或电话号码")?,
        _ => return Err("未知账户操作".into()),
    };
    let _com = crate::system::Apartment::new();
    let target: Vec<u16> = target.encode_utf16().chain([0]).collect();
    let res = unsafe {
        ShellExecuteW(
            null_mut(),
            w!("open"),
            target.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    if res as isize <= 32 {
        Err("请在 Windows 中检查默认应用".into())
    } else {
        Ok(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn no_command_or_query() {
        assert_eq!(
            super::contact("mailto", "a@b.c").as_deref(),
            Some("mailto:a@b.c")
        );
        assert!(super::contact("mailto", "test@b.c?body=test").is_none());
        assert!(super::contact("tel", "123#").is_none());
        assert!(super::page("file:///C:/test").is_none());
    }
}
