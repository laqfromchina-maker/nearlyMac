//! Read-only Disk Utility. The client cannot pass in paths or device names.
use serde_json::{json, Value};
use std::ptr::{null, null_mut};
use windows_sys::Win32::{
    Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
    Storage::FileSystem::*,
    System::{
        Diagnostics::Debug::{GetThreadErrorMode, SetThreadErrorMode, SEM_FAILCRITICALERRORS},
        Ioctl::{
            PropertyStandardQuery, StorageDeviceProperty, IOCTL_STORAGE_QUERY_PROPERTY,
            STORAGE_DEVICE_DESCRIPTOR, STORAGE_PROPERTY_QUERY,
        },
        SystemInformation::GetSystemWindowsDirectoryW,
        SystemServices::{
            FILE_FILE_COMPRESSION, FILE_PERSISTENT_ACLS, FILE_READ_ONLY_VOLUME,
            FILE_SUPPORTS_HARD_LINKS,
        },
        IO::DeviceIoControl,
    },
};

fn letter(path: &str) -> Option<char> {
    match path.as_bytes() {
        [l @ b'A'..=b'Z', b':', b'\\'] => Some(char::from(*l)),
        _ => None,
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

fn system_drive() -> Option<char> {
    let mut buffer = [0; 260];
    let n =
        unsafe { GetSystemWindowsDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if !(3..buffer.len()).contains(&n) {
        return None;
    }
    letter(&String::from_utf16_lossy(&buffer[..3]).to_ascii_uppercase())
}

fn bus_type(bytes: &[u8]) -> Option<i32> {
    // The device descriptor is variable-sized. Only copy the bus type, never
    // vendor strings, serial numbers or unvalidated BOOLEAN fields.
    let offset = std::mem::offset_of!(STORAGE_DEVICE_DESCRIPTOR, BusType);
    Some(i32::from_ne_bytes(
        bytes.get(offset..offset + 4)?.try_into().ok()?,
    ))
}

fn transport(drive: char) -> Option<i32> {
    let device = wide(&format!(r"\\.\{drive}:"));
    let query = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceProperty,
        QueryType: PropertyStandardQuery,
        AdditionalParameters: [0],
    };
    let mut descriptor = [0u8; 4096];
    let mut used = 0;
    unsafe {
        // Desired access 0 permits a property query without read/write access.
        let handle = CreateFileW(
            device.as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            null(),
            OPEN_EXISTING,
            0,
            null_mut(),
        );
        if handle == INVALID_HANDLE_VALUE {
            return None;
        }
        let ok = DeviceIoControl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            std::ptr::from_ref(&query).cast(),
            size_of_val(&query) as u32,
            descriptor.as_mut_ptr().cast(),
            descriptor.len() as u32,
            &mut used,
            null_mut(),
        );
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
    }
    bus_type(descriptor.get(..used as usize)?)
}

#[allow(non_upper_case_globals)]
fn classify(removable: bool, bus: Option<i32>) -> (&'static str, Option<&'static str>) {
    let (group, interface) = match bus {
        Some(BusTypeUsb) => ("external", "USB"),
        Some(BusTypeSd) => ("external", "SD"),
        Some(BusType1394) => ("external", "FireWire"),
        Some(BusTypeNvme) => ("internal", "NVMe"),
        Some(BusTypeAta) => ("internal", "ATA"),
        Some(BusTypeSata) => ("internal", "SATA"),
        Some(BusTypeMmc) => ("internal", "MMC"),
        Some(BusTypeUfs) => ("internal", "UFS"),
        Some(BusTypeSas) => ("internal", "SAS"),
        Some(BusTypeScsi) => ("other", "SCSI"),
        Some(BusTypeRAID) => ("other", "RAID"),
        Some(BusTypeiScsi) => ("other", "iSCSI"),
        Some(BusTypeSpaces) => ("other", "Windows 存储空间"),
        Some(BusTypeVirtual | BusTypeFileBackedVirtual) => ("other", "虚拟磁盘"),
        _ => ("other", ""),
    };
    (
        if removable { "external" } else { group },
        (!interface.is_empty()).then_some(interface),
    )
}

fn describe(volume: &mut Value, flags: u32) {
    volume["readOnly"] = json!(flags & FILE_READ_ONLY_VOLUME != 0);
    let supported: Vec<_> = [
        (FILE_PERSISTENT_ACLS, "访问控制列表"),
        (FILE_FILE_COMPRESSION, "文件压缩"),
        (FILE_SUPPORTS_HARD_LINKS, "硬链接"),
    ]
    .into_iter()
    .filter_map(|(flag, label)| (flags & flag != 0).then_some(label))
    .collect();
    volume["features"] = json!(supported);
}

fn inspect(volume: &mut Value, system: Option<char>) -> Option<()> {
    let path = volume["path"].as_str()?;
    let drive = letter(path)?;
    let root = wide(path);
    let kind = unsafe { GetDriveTypeW(root.as_ptr()) };
    // Match Finder's policy. Never query optical media, mapped shares or
    // unmounted/locked devices for space or a storage descriptor.
    let kind_name = match kind {
        2 => "可移动磁盘",
        3 => "固定磁盘",
        5 => "光盘驱动器",
        6 => "内存盘",
        _ => return None,
    };
    volume["kind"] = json!(kind_name);
    volume["system"] = json!(system == Some(drive));
    let ready = kind != 5 && volume["size"].as_u64().is_some_and(|s| s > 0);
    let bus = if ready && matches!(kind, 2 | 3) {
        transport(drive)
    } else {
        None
    };
    let (group, interface) = classify(kind == 2 || volume["removable"] == true, bus);
    volume["group"] = json!(group);
    volume["interface"] = json!(interface);
    if !ready {
        return Some(());
    }
    volume["mounted"] = json!(true);
    let mut fs = [0u16; 261];
    let mut flags = 0;
    if unsafe {
        GetVolumeInformationW(
            root.as_ptr(),
            null_mut(),
            0,
            null_mut(),
            null_mut(),
            &mut flags,
            fs.as_mut_ptr(),
            fs.len() as u32,
        )
    } != 0
    {
        let end = fs.iter().position(|&n| n == 0).unwrap_or(fs.len());
        volume["fileSystem"] = json!(String::from_utf16_lossy(&fs[..end]));
        describe(volume, flags);
    }
    let (mut sectors, mut bytes, mut free, mut total) = (0, 0, 0, 0);
    if unsafe {
        GetDiskFreeSpaceW(
            root.as_ptr(),
            &mut sectors,
            &mut bytes,
            &mut free,
            &mut total,
        )
    } != 0
        && bytes > 0
        && sectors > 0
    {
        volume["sectorSize"] = json!(bytes);
        volume["clusterSize"] = json!(u64::from(bytes) * u64::from(sectors));
    }
    Some(())
}

pub fn handle(action: &str, _: &Value) -> Result<Value, String> {
    if action != "utilities.disks" {
        return Err("不支持此磁盘操作".into());
    }
    let mut data = crate::finder::handle("finder.list", &json!({"path":"computer"}))?;
    let volumes = data["entries"].as_array_mut().ok_or("未能获取卷列表")?;
    let system = system_drive();
    // A removable device may disappear between enumeration and inspection.
    // Suppress media prompts on this worker thread only.
    let previous = unsafe { GetThreadErrorMode() };
    if unsafe { SetThreadErrorMode(previous | SEM_FAILCRITICALERRORS, null_mut()) } != 0 {
        volumes.retain_mut(|v| inspect(v, system).is_some());
        unsafe {
            SetThreadErrorMode(previous, null_mut());
        }
    }
    Ok(data["entries"].take())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_drive_roots_are_eligible() {
        assert_eq!(letter("D:\\"), Some('D'));
        for root in ["D:", "c:\\", "3:\\", "A:\\dir", "\\\\host\\x", "Z:\\\0"] {
            assert!(letter(root).is_none());
        }
        assert!(handle("utilities.erase", &Value::Null).is_err());
    }

    #[test]
    fn classification_does_not_assume_fixed_means_internal() {
        assert_eq!(classify(false, Some(BusTypeUsb)), ("external", Some("USB")));
        assert_eq!(
            classify(false, Some(BusTypeNvme)),
            ("internal", Some("NVMe"))
        );
        assert_eq!(classify(true, None), ("external", None));
        assert_eq!(classify(false, None), ("other", None));
        assert_eq!(classify(false, Some(BusTypeVirtual)).0, "other");
        assert_eq!(bus_type(&[0; 4]), None);
    }

    #[test]
    fn reported_features_are_conditional() {
        let mut v = json!({});
        describe(&mut v, FILE_READ_ONLY_VOLUME | FILE_SUPPORTS_HARD_LINKS);
        assert_eq!(v["readOnly"], true);
        assert_eq!(v["features"], json!(["硬链接"]));
        describe(&mut v, 0);
        assert_eq!(v["readOnly"], false);
        assert_eq!(v["features"], json!([]));
    }
}
