//! Network settings use local Windows APIs only. Never read a profile's XML or
//! credentials. A connection request must name an existing profile on that adapter.
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    io,
    mem::size_of,
    net::{Ipv4Addr, Ipv6Addr},
    ptr::{addr_of, null, null_mut},
    slice,
};
use windows::{
    core::{HSTRING, PCWSTR},
    Devices::{
        Bluetooth::{BluetoothConnectionStatus, BluetoothDevice, BluetoothLEDevice},
        Enumeration::DeviceInformation,
        Radios::{Radio, RadioAccessStatus, RadioKind, RadioState},
    },
    Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
};
use windows_sys::{
    core::GUID,
    Win32::{
        Foundation::{
            ERROR_ACCESS_DENIED, ERROR_BUFFER_OVERFLOW, ERROR_NDIS_DOT11_POWER_STATE_INVALID,
            ERROR_NO_DATA, ERROR_SERVICE_NOT_ACTIVE, HANDLE,
        },
        NetworkManagement::{IpHelper::*, Ndis::IfOperStatusUp, WiFi::*},
        Networking::WinSock::{
            AF_INET, AF_INET6, AF_UNSPEC, SOCKADDR_IN, SOCKADDR_IN6, SOCKET_ADDRESS,
        },
    },
};

type Reply = Result<Value, String>;

fn check(code: u32) -> Result<(), String> {
    match code {
        0 => Ok(()),
        ERROR_SERVICE_NOT_ACTIVE => Err("Windows WLAN 服务未运行".into()),
        ERROR_NDIS_DOT11_POWER_STATE_INVALID => Err("Wi-Fi 已关闭".into()),
        ERROR_ACCESS_DENIED => Err("Windows 限制了无线网络访问。请检查账户和位置权限。".into()),
        other => Err(io::Error::from_raw_os_error(other as i32).to_string()),
    }
}

// The socket address and strings point into the live GetAdaptersAddresses buffer.
unsafe fn ip(a: &SOCKET_ADDRESS) -> Option<String> {
    if a.lpSockaddr.is_null() || a.iSockaddrLength < 2 {
        return None;
    }
    match (*a.lpSockaddr).sa_family {
        AF_INET if a.iSockaddrLength as usize >= size_of::<SOCKADDR_IN>() => {
            let v4 = &*a.lpSockaddr.cast::<SOCKADDR_IN>();
            Some(Ipv4Addr::from(v4.sin_addr.S_un.S_addr.to_ne_bytes()).to_string())
        }
        AF_INET6 if a.iSockaddrLength as usize >= size_of::<SOCKADDR_IN6>() => {
            let v6 = &*a.lpSockaddr.cast::<SOCKADDR_IN6>();
            let mut s = Ipv6Addr::from(v6.sin6_addr.u.Byte).to_string();
            let zone = v6.Anonymous.sin6_scope_id;
            if zone != 0 {
                s.push_str(&format!("%{zone}"));
            }
            Some(s)
        }
        _ => None,
    }
}
unsafe fn text(ptr: *const u16) -> String {
    if ptr.is_null() {
        String::new()
    } else {
        PCWSTR(ptr).to_string().unwrap_or_default()
    }
}
fn adapters() -> Reply {
    let mut capacity = 15 * 1024u32;
    let flags = GAA_FLAG_INCLUDE_GATEWAYS | GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST;
    for _ in 0..4 {
        if capacity > 32 * 1024 * 1024 {
            return Err("网络接口数据过大".into());
        }
        // Allocate aligned storage and keep it alive throughout linked-list traversal.
        let mut storage = vec![0u64; (capacity as usize).div_ceil(size_of::<u64>())];
        let mut cursor = storage.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        let mut result = Vec::new();
        unsafe {
            match GetAdaptersAddresses(AF_UNSPEC as u32, flags, null(), cursor, &mut capacity) {
                ERROR_BUFFER_OVERFLOW => continue,
                ERROR_NO_DATA => return Ok(json!([])),
                code => check(code)?,
            }
            while let Some(adapter) = cursor.as_ref() {
                cursor = adapter.Next;
                let kind = match adapter.IfType {
                    IF_TYPE_SOFTWARE_LOOPBACK => continue,
                    IF_TYPE_IEEE80211 => "Wi-Fi",
                    IF_TYPE_ETHERNET_CSMACD => "以太网",
                    IF_TYPE_PPP => "点对点连接",
                    IF_TYPE_TUNNEL => "隧道",
                    _ => "网络接口",
                };
                let mut addresses = Vec::new();
                let mut unicast = adapter.FirstUnicastAddress;
                while let Some(item) = unicast.as_ref() {
                    if let Some(address) = ip(&item.Address) {
                        addresses.push(format!("{address}/{}", item.OnLinkPrefixLength));
                    }
                    unicast = item.Next;
                }
                let mut dns = Vec::new();
                let mut server = adapter.FirstDnsServerAddress;
                while let Some(item) = server.as_ref() {
                    if let Some(address) = ip(&item.Address) {
                        dns.push(address);
                    }
                    server = item.Next;
                }
                let mut gateways = Vec::new();
                let mut gateway = adapter.FirstGatewayAddress;
                while let Some(item) = gateway.as_ref() {
                    if let Some(address) = ip(&item.Address) {
                        gateways.push(address);
                    }
                    gateway = item.Next;
                }
                let speed = adapter.ReceiveLinkSpeed;
                result.push(json!({
                    "name":text(adapter.FriendlyName),"description":text(adapter.Description),
                    "kind":kind,"up":adapter.OperStatus==IfOperStatusUp,"addresses":addresses,
                    "gateways":gateways,"dns":dns,"mtu":adapter.Mtu,
                    "speed":if speed==u64::MAX {0}else{speed}
                }));
            }
        }
        result.sort_by_key(|row| row["up"] != true);
        return Ok(Value::Array(result));
    }
    Err("网卡列表发生变化，请刷新后再试".into())
}

struct Wlan(HANDLE);
impl Drop for Wlan {
    fn drop(&mut self) {
        unsafe {
            WlanCloseHandle(self.0, null());
        }
    }
}
struct OwnedList<T>(*mut T);
impl<T> Drop for OwnedList<T> {
    fn drop(&mut self) {
        unsafe {
            WlanFreeMemory(self.0.cast());
        }
    }
}
impl<T> OwnedList<T> {
    fn load(call: impl FnOnce(*mut *mut T) -> u32) -> Result<Self, String> {
        let mut list = null_mut();
        check(call(&mut list))?;
        if list.is_null() {
            return Err("未返回无线网络数据".into());
        }
        Ok(Self(list))
    }
}
fn wide(input: &[u16]) -> String {
    let len = input.iter().position(|v| *v == 0).unwrap_or(input.len());
    String::from_utf16_lossy(&input[..len])
}
fn key(g: &GUID) -> String {
    format!(
        "{:08x}{:04x}{:04x}{:016x}",
        g.data1,
        g.data2,
        g.data3,
        u64::from_be_bytes(g.data4)
    )
}
fn ssid(id: &DOT11_SSID) -> String {
    let n = (id.uSSIDLength as usize).min(id.ucSSID.len());
    String::from_utf8_lossy(&id.ucSSID[..n]).into_owned()
}
fn saved_name(profile: &str, all: &[String]) -> Result<Vec<u16>, String> {
    if profile.is_empty() || profile.contains('\0') || !all.iter().any(|name| name == profile) {
        return Err("请选择此适配器上已保存的 Wi-Fi 网络".into());
    }
    Ok(profile.encode_utf16().chain([0]).collect())
}
fn listed_networks(rows: &[WLAN_AVAILABLE_NETWORK], profiles: &[String]) -> Vec<Value> {
    let mut result = rows
        .iter()
        .map(|n| {
            // SSIDs are arbitrary bytes and the profile name can differ from
            // the display name. Only an exact profile on this NIC is usable.
            let profile = n
                .strProfileName
                .iter()
                .position(|v| *v == 0)
                .and_then(|len| String::from_utf16(&n.strProfileName[..len]).ok())
                .unwrap_or_default();
            let saved = !profile.is_empty() && profiles.contains(&profile);
            json!({
                "ssid":ssid(&n.dot11Ssid),"profile":profile,"saved":saved,
                "signal":n.wlanSignalQuality.min(100),"secure":n.bSecurityEnabled!=0,
                "active":n.dwFlags&WLAN_AVAILABLE_NETWORK_CONNECTED!=0,
                "available":n.bNetworkConnectable!=0,
            })
        })
        .collect::<Vec<_>>();
    result.sort_by_key(|n| (n["active"] != true, std::cmp::Reverse(n["signal"].as_u64())));
    result
}
impl Wlan {
    fn open() -> Result<Self, String> {
        let mut raw = null_mut();
        let mut version = 0;
        check(unsafe { WlanOpenHandle(2, null(), &mut version, &mut raw) })?;
        Ok(Self(raw))
    }
    // WLAN API buffers have a fixed-size header followed by dwNumberOfItems
    // contiguous records. Copy or map while the corresponding OwnedList lives.
    fn interfaces(&self) -> Result<Vec<WLAN_INTERFACE_INFO>, String> {
        unsafe {
            let list = OwnedList::load(|out| WlanEnumInterfaces(self.0, null(), out))?;
            let first = addr_of!((*list.0).InterfaceInfo).cast::<WLAN_INTERFACE_INFO>();
            Ok(slice::from_raw_parts(first, (*list.0).dwNumberOfItems as usize).to_vec())
        }
    }
    fn profiles(&self, guid: &GUID) -> Result<Vec<String>, String> {
        unsafe {
            let list = OwnedList::load(|out| WlanGetProfileList(self.0, guid, null(), out))?;
            let first = addr_of!((*list.0).ProfileInfo).cast::<WLAN_PROFILE_INFO>();
            Ok(
                slice::from_raw_parts(first, (*list.0).dwNumberOfItems as usize)
                    .iter()
                    .filter_map(|row| {
                        let len = row.strProfileName.iter().position(|x| *x == 0)?;
                        String::from_utf16(&row.strProfileName[..len]).ok()
                    })
                    .collect(),
            )
        }
    }
    fn networks(&self, guid: &GUID, profiles: &[String]) -> Result<Vec<Value>, String> {
        unsafe {
            let list =
                OwnedList::load(|out| WlanGetAvailableNetworkList(self.0, guid, 0, null(), out))?;
            let first = addr_of!((*list.0).Network).cast::<WLAN_AVAILABLE_NETWORK>();
            let rows = slice::from_raw_parts(first, (*list.0).dwNumberOfItems as usize);
            Ok(listed_networks(rows, profiles))
        }
    }
    fn snapshot(&self) -> Reply {
        let mut result = Vec::new();
        for iface in self.interfaces()? {
            let guid = &iface.InterfaceGuid;
            let profiles = self.profiles(guid);
            let nearby = self.networks(guid, profiles.as_deref().unwrap_or_default());
            let error = nearby
                .as_ref()
                .err()
                .or_else(|| profiles.as_ref().err())
                .cloned();
            result.push(json!({
                "id":key(guid),"name":wide(&iface.strInterfaceDescription),
                "connected":iface.isState==wlan_interface_state_connected,
                "networks":nearby.unwrap_or_default(),"profiles":profiles.unwrap_or_default(),"error":error,
            }));
        }
        Ok(Value::Array(result))
    }
    fn change(&self, data: &Value, connect: bool) -> Reply {
        let id = data["id"].as_str().ok_or("未指定 Wi-Fi 适配器")?;
        let iface = self
            .interfaces()?
            .into_iter()
            .find(|i| key(&i.InterfaceGuid) == id)
            .ok_or("Wi-Fi 适配器不可用")?;
        let guid = &iface.InterfaceGuid;
        if connect {
            let name = saved_name(
                data["profile"].as_str().unwrap_or(""),
                &self.profiles(guid)?,
            )?;
            let params = WLAN_CONNECTION_PARAMETERS {
                wlanConnectionMode: wlan_connection_mode_profile,
                strProfile: name.as_ptr(),
                dot11BssType: dot11_BSS_type_any,
                ..Default::default()
            };
            check(unsafe { WlanConnect(self.0, guid, &params, null()) })?;
        } else if iface.isState == wlan_interface_state_connected {
            check(unsafe { WlanDisconnect(self.0, guid, null()) })?;
        }
        // WlanConnect reports acceptance. The UI confirms association by re-reading status.
        Ok(Value::Null)
    }
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe {
            RoUninitialize();
        }
    }
}
fn win_error(err: windows::core::Error) -> String {
    err.to_string()
}
fn radio_kind(kind: RadioKind) -> Option<&'static str> {
    match kind {
        RadioKind::Bluetooth => Some("bluetooth"),
        RadioKind::WiFi => Some("wifi"),
        _ => None,
    }
}
fn radios() -> Reply {
    let list = Radio::GetRadiosAsync()
        .and_then(|op| op.join())
        .map_err(win_error)?;
    let mut output = Vec::new();
    for radio in list {
        let Some(kind) = radio_kind(radio.Kind().map_err(win_error)?) else {
            continue;
        };
        let state = radio.State().map_err(win_error)?;
        output.push(json!({
            "name":radio.Name().map_err(win_error)?.to_string(),"kind":kind,
            "enabled":state==RadioState::On,"canChange":matches!(state,RadioState::On|RadioState::Off)
        }));
    }
    Ok(Value::Array(output))
}
fn set_radio(data: &Value) -> Reply {
    let kind = data["kind"].as_str().ok_or("缺少无线设备类型")?;
    let name = data["name"].as_str().ok_or("缺少无线设备名称")?;
    let enabled = data["enabled"].as_bool().ok_or("缺少开关状态")?;
    let list = Radio::GetRadiosAsync()
        .and_then(|op| op.join())
        .map_err(win_error)?;
    let mut selected = None;
    for radio in list {
        if radio_kind(radio.Kind().map_err(win_error)?) == Some(kind)
            && radio.Name().map_err(win_error)?.to_string() == name
        {
            if selected.is_some() {
                return Err("存在多个同名无线设备，无法安全切换".into());
            }
            selected = Some(radio);
        }
    }
    let radio = selected.ok_or("找不到指定无线设备")?;
    let current = radio.State().map_err(win_error)?;
    if !matches!(current, RadioState::On | RadioState::Off) {
        return Err("此无线设备当前不允许切换".into());
    }
    let target = if enabled {
        RadioState::On
    } else {
        RadioState::Off
    };
    if current != target {
        let access = Radio::RequestAccessAsync()
            .and_then(|op| op.join())
            .map_err(win_error)?;
        if access != RadioAccessStatus::Allowed {
            return Err("Windows 未授予无线设备控制权限".into());
        }
        let result = radio
            .SetStateAsync(target)
            .and_then(|op| op.join())
            .map_err(win_error)?;
        if result != RadioAccessStatus::Allowed {
            return Err("Windows 拒绝了此次无线设备切换".into());
        }
    }
    Ok(Value::Null)
}
fn bluetooth() -> windows::core::Result<Value> {
    let selectors = [
        (
            BluetoothDevice::GetDeviceSelectorFromPairingState(true)?,
            BluetoothDevice::GetDeviceSelectorFromConnectionStatus(
                BluetoothConnectionStatus::Connected,
            )?,
        ),
        (
            BluetoothLEDevice::GetDeviceSelectorFromPairingState(true)?,
            BluetoothLEDevice::GetDeviceSelectorFromConnectionStatus(
                BluetoothConnectionStatus::Connected,
            )?,
        ),
    ];
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    for (paired, connected) in selectors {
        let find = |s: &HSTRING| DeviceInformation::FindAllAsyncAqsFilter(s)?.join();
        let devices = find(&paired)?;
        if devices.Size()? == 0 {
            continue;
        }
        let connected = find(&connected).ok().map(|devices| {
            devices
                .into_iter()
                .filter_map(|device| device.Id().ok())
                .collect::<HashSet<_>>()
        });
        for item in devices {
            let id = item.Id()?;
            if !seen.insert(id.clone()) {
                continue;
            }
            let name = item.Name()?.to_string();
            rows.push(
                json!({"name":name,"connected":connected.as_ref().map(|ids|ids.contains(&id))}),
            );
        }
    }
    rows.sort_by_key(|r| r["connected"] != true);
    Ok(Value::Array(rows))
}

pub fn handle(action: &str, data: &Value) -> Reply {
    match action {
        "network.adapters" => adapters(),
        "network.wifi" => Wlan::open()?.snapshot(),
        "network.connect" | "network.disconnect" => {
            Wlan::open()?.change(data, action == "network.connect")
        }
        "network.radios" | "network.setRadio" | "network.bluetooth" => {
            unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(win_error)?;
            let _apt = Apartment;
            match action {
                "network.radios" => radios(),
                "network.setRadio" => set_radio(data),
                _ => bluetooth().map_err(win_error),
            }
        }
        _ => Err("不支持此网络操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wlan_rows_keep_profile_identity_separate_from_display_name() {
        let mut active = WLAN_AVAILABLE_NETWORK {
            wlanSignalQuality: 21,
            bSecurityEnabled: 1,
            bNetworkConnectable: 1,
            dwFlags: WLAN_AVAILABLE_NETWORK_CONNECTED | WLAN_AVAILABLE_NETWORK_HAS_PROFILE,
            ..Default::default()
        };
        active.dot11Ssid.ucSSID[..4].copy_from_slice(b"Cafe");
        active.dot11Ssid.uSSIDLength = 4;
        let profile = "Cafe & 茶 (2)";
        for (dst, src) in active.strProfileName.iter_mut().zip(profile.encode_utf16()) {
            *dst = src;
        }
        let mut other = WLAN_AVAILABLE_NETWORK {
            wlanSignalQuality: 150,
            dot11Ssid: active.dot11Ssid,
            ..Default::default()
        };
        let rows = listed_networks(&[other, active], &[profile.into(), "Cafe".into()]);
        assert_eq!(
            rows[0],
            json!({"ssid":"Cafe","profile":profile,"saved":true,
            "signal":21,"active":true,"available":true,"secure":true})
        );
        assert_eq!(
            rows[1],
            json!({"ssid":"Cafe","profile":"","saved":false,
            "signal":100,"active":false,"available":false,"secure":false})
        );
        assert_eq!(listed_networks(&[active], &[])[0]["saved"], false);
        other.strProfileName[0] = 0xd800;
        assert_eq!(
            listed_networks(&[other], &["\u{fffd}".into()])[0]["saved"],
            false
        );
        assert!(listed_networks(&[], &[]).is_empty());
    }

    #[test]
    fn wlan_errors_distinguish_permission_service_and_radio() {
        assert!(check(ERROR_ACCESS_DENIED).unwrap_err().contains("位置权限"));
        assert!(check(ERROR_SERVICE_NOT_ACTIVE)
            .unwrap_err()
            .contains("WLAN"));
        assert!(check(ERROR_NDIS_DOT11_POWER_STATE_INVALID)
            .unwrap_err()
            .contains("已关闭"));
    }
    #[test]
    fn only_exact_saved_names_are_accepted() {
        let saved = vec!["Office & 茶".into()];
        assert_eq!(saved_name("Office & 茶", &saved).unwrap().last(), Some(&0));
        for value in ["", "Office", "Office & 茶\0", "office & 茶"] {
            assert!(saved_name(value, &saved).is_err());
        }
    }
    #[test]
    fn counted_ssid_and_socket_addresses() {
        let mut ssid_value = DOT11_SSID::default();
        ssid_value.ucSSID[..4].copy_from_slice(b"ABCX");
        ssid_value.uSSIDLength = 3;
        assert_eq!(ssid(&ssid_value), "ABC");
        let mut addr = SOCKADDR_IN::default();
        addr.sin_family = AF_INET;
        addr.sin_addr.S_un.S_addr = u32::from_ne_bytes([192, 0, 2, 4]);
        let mut sock = SOCKET_ADDRESS {
            lpSockaddr: (&mut addr as *mut SOCKADDR_IN).cast(),
            iSockaddrLength: size_of::<SOCKADDR_IN>() as i32,
        };
        assert_eq!(unsafe { ip(&sock) }.as_deref(), Some("192.0.2.4"));
        sock.iSockaddrLength = 1;
        assert_eq!(unsafe { ip(&sock) }, None);
        assert!(handle("network.invalid", &Value::Null).is_err());
    }
}
