//! Six on-demand, local utilities. Device enumeration and system queries run on
//! the IPC worker. Only the explicit launch action opens a native window.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    mem::size_of,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    ptr::{null, null_mut},
};
use windows::{
    core::{BSTR, HSTRING, PCWSTR},
    Win32::System::{Com::*, Variant::VARIANT, Wmi::*},
};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_NO_MORE_ITEMS},
    Graphics::Printing::*,
    Media::Audio::*,
    Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT,
    System::{
        EventLog::*,
        SystemInformation::{GetSystemDirectoryW, GetTickCount64},
    },
    UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

type Reply = Result<Value, String>;

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
fn string(s: &[u16]) -> String {
    String::from_utf16_lossy(s.split(|c| *c == 0).next().unwrap_or_default())
        .trim()
        .to_owned()
}

fn system_dir() -> Result<PathBuf, String> {
    let mut buffer = [0; 512];
    let len = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if len == 0 || len >= buffer.len() {
        return Err("未找到 Windows 系统目录".into());
    }
    Ok(PathBuf::from(string(&buffer[..len])))
}

fn launch(data: &Value) -> Reply {
    if data["confirmed"] != true {
        return Err("请先选择要打开的系统工具".into());
    }
    let path = match data["target"].as_str() {
        Some("btshare") => system_dir()?.join("fsquirt.exe"),
        Some("color") => system_dir()?.join("colorcpl.exe"),
        Some("printers") => PathBuf::from("ms-settings:printers"),
        Some("sound") => PathBuf::from("ms-settings:sound"),
        Some("bluetooth") => PathBuf::from("ms-settings:bluetooth"),
        _ => return Err("未知系统工具".into()),
    };
    let command = wide(&path.to_string_lossy());
    let _apt = crate::system::Apartment::new();
    if unsafe {
        ShellExecuteW(
            null_mut(),
            windows_sys::w!("open"),
            command.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    } as isize
        <= 32
    {
        return Err("Windows 未能打开此工具，请检查系统组件是否可用。".into());
    }
    Ok(Value::Null)
}

// Only named, non-identifying inventory fields. Do not query serial numbers,
// product keys, account information or arbitrary WQL supplied by a caller.
fn inventory(section: &str) -> Option<(&'static str, &'static str)> {
    Some(match section{
        "overview"=>("Win32_ComputerSystem","Manufacturer,Model,SystemType,TotalPhysicalMemory,NumberOfProcessors,NumberOfLogicalProcessors"),
        "os"=>("Win32_OperatingSystem","Caption,Version,BuildNumber,OSArchitecture,TotalVisibleMemorySize,FreePhysicalMemory,LastBootUpTime"),
        "cpu"=>("Win32_Processor","Name,Manufacturer,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed,L2CacheSize,L3CacheSize,AddressWidth"),
        "memory"=>("Win32_PhysicalMemory","BankLabel,DeviceLocator,Manufacturer,Capacity,Speed,ConfiguredClockSpeed,SMBIOSMemoryType,FormFactor"),
        "video"=>("Win32_VideoController","Name,VideoProcessor,DriverVersion,DriverDate,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate"),
        "storage"=>("Win32_DiskDrive","Model,Manufacturer,MediaType,InterfaceType,Size,Partitions,Status"),
        "board"=>("Win32_BaseBoard","Manufacturer,Product,Version,Status"),
        "bios"=>("Win32_BIOS","Manufacturer,SMBIOSBIOSVersion,ReleaseDate,Version"),
        _=>return None,
    })
}

fn information(section: &str) -> Reply {
    let (class, columns) = inventory(section).ok_or("未知系统信息分类")?;
    let _apt = crate::system::Apartment::new();
    let empty = BSTR::new();
    let mut rows = Vec::new();
    unsafe {
        let locator: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)
            .map_err(|_| "WMI 服务不可用")?;
        let service = locator
            .ConnectServer(
                &BSTR::from(r"ROOT\CIMV2"),
                &empty,
                &empty,
                &empty,
                WBEM_FLAG_CONNECT_USE_MAX_WAIT.0,
                &empty,
                None,
            )
            .map_err(|_| "无法连接本机 WMI 服务")?;
        CoSetProxyBlanket(
            &service,
            10,
            0,
            PCWSTR::null(),
            RPC_C_AUTHN_LEVEL_CALL,
            RPC_C_IMP_LEVEL_IMPERSONATE,
            None,
            EOAC_NONE,
        )
        .map_err(|_| "无法读取此类系统信息")?;
        let sql = format!("SELECT {columns} FROM {class}");
        let records = service
            .ExecQuery(
                &BSTR::from("WQL"),
                &BSTR::from(sql.as_str()),
                WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                None,
            )
            .map_err(|_| "Windows 未返回这类硬件信息")?;
        while rows.len() < 128 {
            let mut item = [None];
            let mut n = 0;
            let status = records.Next(3500, &mut item, &mut n);
            if status.is_err() {
                return Err("Windows 无法获取此类硬件信息".into());
            }
            if status.0 == WBEM_S_TIMEDOUT.0 {
                return Err("读取超时，请重试。".into());
            }
            let Some(obj) = item[0].take() else {
                break;
            };
            let mut row = json!({});
            for key in columns.split(',') {
                let mut value = VARIANT::default();
                if obj
                    .Get(&HSTRING::from(key), 0, &mut value, None, None)
                    .is_ok()
                {
                    if let Ok(v) = BSTR::try_from(&value) {
                        let s = v.to_string();
                        if !s.trim().is_empty() {
                            row[key] = json!(s.trim());
                        }
                    }
                }
            }
            if section == "overview" {
                row["Uptime"] = json!(GetTickCount64() / 1000);
            }
            rows.push(row);
        }
    }
    Ok(json!(rows))
}

// Render system properties, never the event body, EventData, login account,
// machine name or credentials. Only the two public local channels are exposed.
struct Event(EVT_HANDLE);
impl Drop for Event {
    fn drop(&mut self) {
        if self.0 != 0 {
            unsafe {
                EvtClose(self.0);
            }
        }
    }
}

fn event_filter(data: &Value) -> Result<(&'static str, String), String> {
    let channel = match data["channel"].as_str() {
        Some("Application") => "Application",
        Some("System") => "System",
        _ => return Err("未知事件日志".into()),
    };
    let mut predicates = Vec::new();
    match data["level"].as_str().unwrap_or("all") {
        "all" => (),
        "error" => predicates.push("(Level=1 or Level=2)".into()),
        "warning" => predicates.push("Level=3".into()),
        "info" => predicates.push("(Level=4 or Level=5 or Level=0)".into()),
        _ => return Err("无效日志级别".into()),
    }
    let hours = match data["range"].as_str().unwrap_or("all") {
        "all" => 0u64,
        "hour" => 1,
        "day" => 24,
        "week" => 168,
        _ => return Err("无效时间范围".into()),
    };
    if hours > 0 {
        predicates.push(format!(
            "TimeCreated[timediff(@SystemTime) <= {}]",
            hours * 3_600_000
        ));
    }
    if let Some(before) = data["before"].as_u64().filter(|n| *n > 0) {
        predicates.push(format!("EventRecordID < {before}"));
    }
    let query = if predicates.is_empty() {
        "*".to_string()
    } else {
        format!("*[System[{}]]", predicates.join(" and "))
    };
    Ok((channel, query))
}

fn safe_provider(name: &str) -> bool {
    let lower = name.to_lowercase();
    !name.is_empty()
        && ![
            "security",
            "credential",
            "kerberos",
            "logon",
            "authentication",
            "password",
            "lsasrv",
            "schannel",
            "credentialmanager",
            "winlogon",
            "ntlm",
            "cryptography",
            "vault",
            "安全",
            "凭据",
            "密码",
        ]
        .iter()
        .any(|key| lower.contains(key))
}

// Only consume UTF-16 strings contained in the actual API response buffer.
fn bounded_utf16<T>(buffer: &[T], ptr: *const u16) -> String {
    let start = buffer.as_ptr() as usize;
    let end = start + std::mem::size_of_val(buffer);
    let at = ptr as usize;
    if at < start || at >= end || at % 2 != 0 {
        return String::new();
    }
    string(unsafe { std::slice::from_raw_parts(ptr, ((end - at) / 2).min(2048)) })
}

fn event_row(cx: &Event, item: &Event) -> Option<(u64, Option<Value>)> {
    let mut buf = vec![EVT_VARIANT::default(); 128];
    let mut bytes = 0;
    let mut count = 0;
    loop {
        let capacity = std::mem::size_of_val(buf.as_slice()) as u32;
        if unsafe {
            EvtRender(
                cx.0,
                item.0,
                EvtRenderEventValues,
                capacity,
                buf.as_mut_ptr().cast(),
                &mut bytes,
                &mut count,
            )
        } != 0
        {
            break;
        }
        if bytes <= capacity || bytes > 64 * 1024 {
            return None;
        }
        buf.resize(
            (bytes as usize).div_ceil(size_of::<EVT_VARIANT>()),
            EVT_VARIANT::default(),
        );
    }
    let field = |id: i32, ty: i32| -> Option<EVT_VARIANT> {
        let v = *buf.get(id as usize)?;
        (id < count as i32 && v.Type == ty as u32).then_some(v)
    };
    unsafe {
        let record = field(EvtSystemEventRecordId, EvtVarTypeUInt64)?
            .Anonymous
            .UInt64Val;
        let name = bounded_utf16(
            &buf,
            field(EvtSystemProviderName, EvtVarTypeString)?
                .Anonymous
                .StringVal,
        );
        if !safe_provider(&name) {
            return Some((record, None));
        }
        let created = field(EvtSystemTimeCreated, EvtVarTypeFileTime)?
            .Anonymous
            .FileTimeVal;
        let id = field(EvtSystemEventID, EvtVarTypeUInt16)?
            .Anonymous
            .UInt16Val;
        let level = field(EvtSystemLevel, EvtVarTypeByte).map(|v| v.Anonymous.ByteVal);
        let task = field(EvtSystemTask, EvtVarTypeUInt16).map(|v| v.Anonymous.UInt16Val);
        let opcode = field(EvtSystemOpcode, EvtVarTypeByte).map(|v| v.Anonymous.ByteVal);
        let time = created.checked_sub(116_444_736_000_000_000)? / 10000;
        Some((
            record,
            Some(
                json!({"source":name,"id":id,"record":record,"time":time,"level":level,"task":task,"opcode":opcode}),
            ),
        ))
    }
}

fn events(data: &Value) -> Reply {
    let (channel, xpath) = event_filter(data)?;
    let result = Event(unsafe {
        EvtQuery(
            0,
            wide(channel).as_ptr(),
            wide(&xpath).as_ptr(),
            EvtQueryChannelPath | EvtQueryReverseDirection,
        )
    });
    if result.0 == 0 {
        return Err("无法打开本机事件日志，请检查读取权限。".into());
    }
    let cx = Event(unsafe { EvtCreateRenderContext(0, null(), EvtRenderContextSystem) });
    if cx.0 == 0 {
        return Err("无法读取事件字段".into());
    }
    let mut items = Vec::new();
    let mut last = None;
    let mut more = true;
    for _ in 0..32 {
        let mut handles = [0isize; 16];
        let mut n = 0u32;
        if unsafe {
            EvtNext(
                result.0,
                handles.len() as u32,
                handles.as_mut_ptr(),
                1000,
                0,
                &mut n,
            )
        } == 0
        {
            if unsafe { GetLastError() } != ERROR_NO_MORE_ITEMS {
                return Err("读取事件超时或日志已更新，请刷新。".into());
            }
            more = false;
            break;
        }
        for h in handles.into_iter().take(n as usize) {
            let item = Event(h);
            if let Some((id, row)) = event_row(&cx, &item) {
                last = Some(id);
                if let Some(row) = row {
                    items.push(row);
                }
            }
        }
        if n == 0 {
            more = false;
            break;
        }
        if items.len() >= 100 {
            break;
        }
    }
    Ok(json!({"events":items,"next":if more{last}else{None}}))
}

fn midi() -> Value {
    let mut rows = Vec::new();
    unsafe {
        for i in 0..midiInGetNumDevs().min(1024) {
            let mut c = MIDIINCAPSW::default();
            if midiInGetDevCapsW(i as usize, &mut c, size_of::<MIDIINCAPSW>() as u32) == 0 {
                let (name, version, vendor, product) =
                    (c.szPname, c.vDriverVersion, c.wMid, c.wPid);
                rows.push(json!({"flow":"input","name":string(&name),"version":version,"vendor":vendor,"product":product}));
            }
        }
        for i in 0..midiOutGetNumDevs().min(1024) {
            let mut c = MIDIOUTCAPSW::default();
            if midiOutGetDevCapsW(i as usize, &mut c, size_of::<MIDIOUTCAPSW>() as u32) == 0 {
                let (name, version, vendor, product, tech, voices, channels) = (
                    c.szPname,
                    c.vDriverVersion,
                    c.wMid,
                    c.wPid,
                    c.wTechnology,
                    c.wVoices,
                    c.wChannelMask,
                );
                rows.push(
                    json!({"flow":"output","name":string(&name),"version":version,"vendor":vendor,
                    "product":product,"technology":tech,"voices":voices,"channels":channels}),
                );
            }
        }
    }
    json!(rows)
}

// Print enumeration uses level 4 (local cache). Contact a specific queue only
// after the user selects it, and reject names that are not installed.
fn spool(
    mut fill: impl FnMut(*mut u8, u32, &mut u32, &mut u32) -> i32,
) -> Result<(Vec<usize>, usize), String> {
    let mut buf = Vec::<usize>::new();
    for _ in 0..3 {
        let mut needed = 0;
        let mut n = 0;
        let capacity = std::mem::size_of_val(buf.as_slice()) as u32;
        let ptr = if buf.is_empty() {
            null_mut()
        } else {
            buf.as_mut_ptr().cast()
        };
        if fill(ptr, capacity, &mut needed, &mut n) != 0 {
            return Ok((buf, n as usize));
        }
        if needed <= capacity || needed > 16 * 1024 * 1024 {
            return Err("Windows 打印服务无法读取此列表。".into());
        }
        buf.resize((needed as usize).div_ceil(size_of::<usize>()), 0);
    }
    Err("打印队列正在变化，请刷新。".into())
}
fn printers() -> Reply {
    let (buf, n) = spool(|p, bytes, needed, n| unsafe {
        EnumPrintersW(
            PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS,
            null(),
            4,
            p,
            bytes,
            needed,
            n,
        )
    })?;
    if n > std::mem::size_of_val(buf.as_slice()) / size_of::<PRINTER_INFO_4W>() {
        return Err("无效打印机列表".into());
    }
    let mut default = [0u16; 1024];
    let mut len = default.len() as u32;
    let default = if unsafe { GetDefaultPrinterW(default.as_mut_ptr(), &mut len) } != 0 {
        string(&default)
    } else {
        String::new()
    };
    let mut devices = Vec::new();
    for i in 0..n {
        let item = unsafe { &*buf.as_ptr().cast::<PRINTER_INFO_4W>().add(i) };
        let name = bounded_utf16(&buf, item.pPrinterName);
        if !name.is_empty() {
            devices.push(json!({"name":name,"default":name==default,"network":item.Attributes & PRINTER_ATTRIBUTE_NETWORK!=0}));
        }
    }
    devices.sort_by_key(|row| row["default"] != true);
    Ok(json!(devices))
}

struct Printer(PRINTER_HANDLE);
impl Drop for Printer {
    fn drop(&mut self) {
        unsafe {
            ClosePrinter(self.0);
        }
    }
}
fn queue(data: &Value) -> Reply {
    let name = data["name"].as_str().ok_or("未选择打印机")?;
    if !printers()?
        .as_array()
        .is_some_and(|list| list.iter().any(|item| item["name"] == name))
    {
        return Err("打印机已被移除，请刷新。".into());
    }
    let mut handle = PRINTER_HANDLE::default();
    if unsafe { OpenPrinterW(wide(name).as_ptr(), &mut handle, null()) } == 0 {
        return Err("无法连接到此打印队列。".into());
    }
    let p = Printer(handle);
    let (buf, n) =
        spool(|ptr, bytes, needed, n| unsafe { EnumJobsW(p.0, 0, 128, 1, ptr, bytes, needed, n) })?;
    if n > std::mem::size_of_val(buf.as_slice()) / size_of::<JOB_INFO_1W>() {
        return Err("无效的打印队列".into());
    }
    let mut jobs = Vec::new();
    for i in 0..n {
        let job = unsafe { &*buf.as_ptr().cast::<JOB_INFO_1W>().add(i) };
        let document = bounded_utf16(&buf, job.pDocument);
        let title = Path::new(&document)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or_default();
        jobs.push(
            json!({"id":job.JobId,"name":title,"status":job.Status,"position":job.Position,
            "pages":job.TotalPages,"printed":job.PagesPrinted}),
        );
    }
    let meta=spool(|ptr,bytes,needed,_|unsafe{GetPrinterW(p.0,2,ptr,bytes,needed)}).ok()
        .and_then(|(buf,_)|{
            if std::mem::size_of_val(buf.as_slice())<size_of::<PRINTER_INFO_2W>() {return None;}
            let i=unsafe{&*buf.as_ptr().cast::<PRINTER_INFO_2W>()};
            Some(json!({"status":i.Status,"driver":bounded_utf16(&buf,i.pDriverName),"jobs":i.cJobs}))
        });
    Ok(json!({"jobs":jobs,"printer":meta}))
}

const ICC_LIMIT: usize = 16 * 1024 * 1024;
fn color_dir() -> Result<PathBuf, String> {
    Ok(system_dir()?.join(r"spool\drivers\color"))
}
fn color_name(name: &str) -> bool {
    name.chars()
        .all(|c| !c.is_control() && !r#"\/:*?"<>|"#.contains(c))
        && name.rsplit_once('.').is_some_and(|(stem, ext)| {
            !stem.is_empty() && (ext.eq_ignore_ascii_case("icc") || ext.eq_ignore_ascii_case("icm"))
        })
}
fn profile_names() -> Result<Vec<String>, String> {
    let dir = color_dir()?;
    let mut names = Vec::new();
    for e in fs::read_dir(dir)
        .map_err(|_| "无法读取 Windows 颜色目录")?
        .flatten()
    {
        let Ok(name) = e.file_name().into_string() else {
            continue;
        };
        if color_name(&name)
            && e.metadata().is_ok_and(|m| {
                m.is_file() && m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
            })
        {
            names.push(name);
        }
    }
    names.sort_by_key(|s| s.to_lowercase());
    Ok(names)
}
fn be(data: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_be_bytes(
        data.get(offset..offset + 4)?.try_into().ok()?,
    ))
}
fn word(data: &[u8], offset: usize) -> Option<u16> {
    Some(u16::from_be_bytes(
        data.get(offset..offset + 2)?.try_into().ok()?,
    ))
}
fn code(data: &[u8], offset: usize) -> String {
    let Some(bytes) = data.get(offset..offset + 4) else {
        return String::new();
    };
    bytes
        .iter()
        .map(|b| {
            if b.is_ascii_graphic() {
                char::from(*b)
            } else {
                ' '
            }
        })
        .collect::<String>()
        .trim()
        .to_owned()
}

fn tag_text(d: &[u8]) -> Option<String> {
    let text = match d.get(..4)? {
        b"desc" | b"text" => {
            let value = if &d[..4] == b"desc" {
                d.get(12..12 + be(d, 8)? as usize)?
            } else {
                d.get(8..)?
            };
            String::from_utf8_lossy(&value[..value.len().min(2048)]).to_string()
        }
        b"mluc" => {
            let n = be(d, 8)? as usize;
            if n > 256 || be(d, 12)? != 12 {
                return None;
            }
            let mut selected = None;
            let mut score = 0;
            for i in 0..n {
                let base = 16 + i * 12;
                let lang = d.get(base..base + 2)?;
                let rank = match lang {
                    b"zh" => 3,
                    b"en" => 2,
                    _ => 1,
                };
                let len = be(d, base + 4)? as usize;
                let off = be(d, base + 8)? as usize;
                if rank > score && len % 2 == 0 && len > 0 {
                    let bytes = d.get(off..off.checked_add(len)?)?;
                    let utf16 = bytes
                        .chunks_exact(2)
                        .take(1024)
                        .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
                        .collect::<Vec<_>>();
                    selected = Some(string(&utf16));
                    score = rank;
                }
            }
            selected?
        }
        _ => return None,
    };
    let text = text.split('\0').next()?.trim().to_string();
    (!text.is_empty()).then_some(text)
}
fn xyz(d: &[u8]) -> Option<[f64; 3]> {
    if d.get(..4)? != b"XYZ " {
        return None;
    }
    let v = |p| be(d, p).map(|n| n as i32 as f64 / 65536.);
    Some([v(8)?, v(12)?, v(16)?])
}

fn parse_icc(data: &[u8]) -> Option<Value> {
    if data.len() < 132 || data.len() > ICC_LIMIT || data.get(36..40)? != b"acsp" {
        return None;
    }
    let size = be(data, 0)? as usize;
    let d = data.get(..size)?;
    let count = be(d, 128)? as usize;
    if count > 4096 || 132 + count * 12 > d.len() {
        return None;
    }
    let mut tags = Vec::new();
    let mut meta = json!({});
    for i in 0..count {
        let start = 132 + i * 12;
        let key = code(d, start);
        let offset = be(d, start + 4)? as usize;
        let length = be(d, start + 8)? as usize;
        if offset < 132 + count * 12 || length < 8 {
            return None;
        }
        let tag = d.get(offset..offset.checked_add(length)?)?;
        let kind = code(tag, 0);
        match key.as_str() {
            "desc" | "cprt" | "dmnd" | "dmdd" => meta[&key] = json!(tag_text(tag)),
            "rXYZ" | "gXYZ" | "bXYZ" | "wtpt" => meta[&key] = json!(xyz(tag)),
            _ => {}
        }
        tags.push(json!({"key":key,"type":kind,"size":length}));
    }
    let date = if (1..=12).contains(&word(d, 26)?) && (1..=31).contains(&word(d, 28)?) {
        Some(format!(
            "{:04}-{:02}-{:02}",
            word(d, 24)?,
            word(d, 26)?,
            word(d, 28)?
        ))
    } else {
        None
    };
    Some(json!({
        "size":size,"version":format!("{}.{}.{}",d[8],d[9]>>4,d[9]&15),
        "class":code(d,12),"space":code(d,16),"pcs":code(d,20),"date":date,
        "platform":code(d,40),"creator":code(d,80),"intent":be(d,64)?,
        "tags":tags,"meta":meta,
    }))
}
fn profile(data: &Value) -> Reply {
    let mut bytes = Vec::new();
    if let Some(content) = data["bytes"].as_str() {
        if content.len() > ICC_LIMIT.div_ceil(3) * 4 {
            return Err("描述文件不能大于 16 MB".into());
        }
        bytes = STANDARD.decode(content).map_err(|_| "文件编码无效")?;
    } else {
        let name = data["name"].as_str().ok_or("未选择颜色描述文件")?;
        if !profile_names()?.iter().any(|s| s == name) {
            return Err("该描述文件已不可用，请刷新。".into());
        }
        fs::File::open(color_dir()?.join(name))
            .and_then(|f| f.take((ICC_LIMIT + 1) as u64).read_to_end(&mut bytes))
            .map_err(|_| "无法读取颜色描述文件")?;
    }
    parse_icc(&bytes).ok_or_else(|| "不是有效的 ICC 描述文件，或超过 16 MB。".into())
}

pub fn handle(action: &str, data: &Value) -> Reply {
    match action {
        "bench.system" => information(data["section"].as_str().unwrap_or("overview")),
        "bench.events" => events(data),
        "bench.printers" => printers(),
        "bench.queue" => queue(data),
        "bench.midi" => Ok(midi()),
        "bench.profiles" => Ok(json!(profile_names()?)),
        "bench.profile" => profile(data),
        "bench.launch" => launch(data),
        _ => Err("未知实用工具操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restrict_local_queries_and_native_launches() {
        assert!(inventory("Win32_UserAccount").is_none());
        assert!(event_filter(&json!({"channel":"Security"})).is_err());
        assert!(event_filter(&json!({"channel":"Application","level":"*"})).is_err());
        let (_, q) =
            event_filter(&json!({"channel":"System","level":"error","range":"hour","before":12}))
                .unwrap();
        assert_eq!(q,"*[System[(Level=1 or Level=2) and TimeCreated[timediff(@SystemTime) <= 3600000] and EventRecordID < 12]]");
        assert!(!safe_provider("Microsoft-Windows-Security-Auditing"));
        assert!(!safe_provider("Credential Manager"));
        assert!(safe_provider("Microsoft-Windows-Kernel-Power"));
        assert!(launch(&json!({"target":"btshare"})).is_err());
        assert!(launch(&json!({"target":"unknown","confirmed":true})).is_err());
    }
    #[test]
    fn validates_icc_tag_bounds_and_descriptions() {
        assert!(!color_name(r"..\profile.icc"));
        assert!(!color_name("a.txt:evil.icm"));
        assert!(color_name("测试.ICM"));
        let mut data = [0u8; 164];
        data[..4].copy_from_slice(&164u32.to_be_bytes());
        data[8] = 4;
        data[9] = 0x23;
        data[36..40].copy_from_slice(b"acsp");
        data[128..132].copy_from_slice(&1u32.to_be_bytes());
        data[132..136].copy_from_slice(b"desc");
        data[136..140].copy_from_slice(&144u32.to_be_bytes());
        data[140..144].copy_from_slice(&20u32.to_be_bytes());
        data[144..148].copy_from_slice(b"desc");
        data[152..156].copy_from_slice(&4u32.to_be_bytes());
        data[156..160].copy_from_slice(b"ABC\0");
        let p = parse_icc(&data).unwrap();
        assert_eq!(p["version"], "4.2.3");
        assert_eq!(p["meta"]["desc"], "ABC");
        assert!(parse_icc(&data[..163]).is_none());
        data[136..140].copy_from_slice(&0xfffffff0u32.to_be_bytes());
        assert!(parse_icc(&data).is_none());
    }
    #[test]
    fn localized_icc_and_bounded_printer_strings() {
        let tag = b"mluc\0\0\0\0\0\0\0\x01\0\0\0\x0czhCN\0\0\0\x04\0\0\0\x1c\x98\x9c\x82\x72";
        assert_eq!(tag_text(tag).as_deref(), Some("颜色"));
        let buf = wide("打印机");
        assert_eq!(bounded_utf16(&buf, buf.as_ptr()), "打印机");
        assert!(bounded_utf16(&buf, null()).is_empty());
    }
}
