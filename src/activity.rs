//! Activity Monitor. Only counters and executable basenames leave this module.
//! Samples are taken on demand on an RPC worker, with no polling thread.
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    mem::size_of,
    path::{Path, PathBuf},
    ptr::{null, null_mut},
    sync::Mutex,
    time::{Duration, Instant},
};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{
            CloseHandle, FILETIME, HANDLE, HWND, INVALID_HANDLE_VALUE, LPARAM, STILL_ACTIVE,
        },
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
        NetworkManagement::{IpHelper::*, Ndis::IfOperStatusUp},
        Security::*,
        System::{
            Diagnostics::ToolHelp::*, Performance::*, ProcessStatus::*,
            RemoteDesktop::ProcessIdToSessionId, SystemInformation::*, Threading::*,
        },
        UI::WindowsAndMessaging::*,
    },
};

struct Handle(HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}

fn process(pid: u32) -> Option<Handle> {
    let h = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    (!h.is_null()).then(|| Handle(h))
}

fn ticks(t: FILETIME) -> u64 {
    (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime)
}

const TICKS_PER_SEC: f64 = 10_000_000.;
const UNIX_OFFSET: u64 = 116_444_736_000_000_000;

#[derive(Clone, Copy)]
struct Cpu {
    idle: u64,
    kernel: u64,
    user: u64,
}

impl Cpu {
    fn read() -> Option<Self> {
        let [mut idle, mut kernel, mut user] = [FILETIME::default(); 3];
        if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } == 0 {
            return None;
        }
        Some(Self {
            idle: ticks(idle),
            kernel: ticks(kernel),
            user: ticks(user),
        })
    }

    fn usage(self, prev: Self) -> Option<[f64; 4]> {
        // GetSystemTimes includes idle ticks in the kernel counter.
        let idle = self.idle.checked_sub(prev.idle)?;
        let kernel = self.kernel.checked_sub(prev.kernel)?;
        let user = self.user.checked_sub(prev.user)?;
        let total = kernel.checked_add(user)?;
        if total == 0 {
            return None;
        }
        let kernel = kernel.checked_sub(idle)?;
        let percent = |v: u64| v as f64 * 100. / total as f64;
        Some([
            percent(user + kernel),
            percent(user),
            percent(kernel),
            percent(idle),
        ])
    }
}

#[derive(Clone, Copy, Default)]
struct Bytes(u64, u64);

impl Bytes {
    fn delta(self, old: Self) -> Option<Self> {
        Some(Self(self.0.checked_sub(old.0)?, self.1.checked_sub(old.1)?))
    }
    fn rates(self, seconds: f64) -> [f64; 2] {
        [self.0 as f64 / seconds, self.1 as f64 / seconds]
    }
}

type Network = HashMap<u64, Bytes>;

fn network() -> Option<Network> {
    let mut table = null_mut();
    if unsafe { GetIfTable2(&mut table) } != 0 || table.is_null() {
        return None;
    }
    let mut physical = Network::new();
    let mut other = Network::new();
    unsafe {
        // Skip loopback and tunnels. Prefer hardware adapters to avoid counting
        // VPN or virtual-switch traffic twice. Keep no addresses or names.
        let rows =
            std::slice::from_raw_parts((*table).Table.as_ptr(), (*table).NumEntries as usize);
        for r in rows {
            if r.OperStatus != IfOperStatusUp
                || matches!(r.Type, IF_TYPE_SOFTWARE_LOOPBACK | IF_TYPE_TUNNEL)
            {
                continue;
            }
            let dst = if r.InterfaceAndOperStatusFlags._bitfield & 1 != 0 {
                &mut physical
            } else {
                &mut other
            };
            dst.insert(r.InterfaceLuid.Value, Bytes(r.InOctets, r.OutOctets));
        }
        FreeMibTable(table.cast());
    }
    Some(if physical.is_empty() { other } else { physical })
}

fn traffic(now: &Network, previous: &Network, seconds: f64) -> Option<[f64; 2]> {
    let mut sum = Bytes::default();
    for (id, counts) in now {
        // New adapters and reset counters need a fresh baseline.
        let change = counts.delta(*previous.get(id)?)?;
        sum.0 = sum.0.checked_add(change.0)?;
        sum.1 = sum.1.checked_add(change.1)?;
    }
    Some(sum.rates(seconds))
}

// PDH handles are opaque and access is serialized by MONITOR. Use the English
// counter API on every locale. Process I/O is never substituted for disk I/O.
struct Disk {
    query: usize,
    read: usize,
    write: usize,
    ready: bool,
}

impl Disk {
    fn open() -> Option<Self> {
        unsafe {
            let mut query = null_mut();
            if PdhOpenQueryW(null(), 0, &mut query) != 0 {
                return None;
            }
            let (mut read, mut write) = (null_mut(), null_mut());
            if PdhAddEnglishCounterW(
                query,
                w!(r"\PhysicalDisk(_Total)\Disk Read Bytes/sec"),
                0,
                &mut read,
            ) != 0
                || PdhAddEnglishCounterW(
                    query,
                    w!(r"\PhysicalDisk(_Total)\Disk Write Bytes/sec"),
                    0,
                    &mut write,
                ) != 0
            {
                PdhCloseQuery(query);
                return None;
            }
            Some(Self {
                query: query as usize,
                read: read as usize,
                write: write as usize,
                ready: false,
            })
        }
    }
    fn counter(handle: usize) -> Option<f64> {
        const PDH_FMT_NOCAP100: u32 = 0x8000;
        let mut v = PDH_FMT_COUNTERVALUE::default();
        let status = unsafe {
            PdhGetFormattedCounterValue(
                handle as _,
                PDH_FMT_DOUBLE | PDH_FMT_NOCAP100,
                null_mut(),
                &mut v,
            )
        };
        if status != 0 || !matches!(v.CStatus, PDH_CSTATUS_VALID_DATA | PDH_CSTATUS_NEW_DATA) {
            return None;
        }
        let n = unsafe { v.Anonymous.doubleValue };
        (n.is_finite() && n >= 0.).then_some(n)
    }
    fn read(&mut self) -> Option<[f64; 2]> {
        if unsafe { PdhCollectQueryData(self.query as _) } != 0 {
            self.ready = false;
            return None;
        }
        if !std::mem::replace(&mut self.ready, true) {
            return None;
        }
        Some([Self::counter(self.read)?, Self::counter(self.write)?])
    }
}
impl Drop for Disk {
    fn drop(&mut self) {
        unsafe {
            PdhCloseQuery(self.query as _);
        }
    }
}

fn memory() -> Option<PERFORMANCE_INFORMATION> {
    let mut info = PERFORMANCE_INFORMATION::default();
    let n = size_of::<PERFORMANCE_INFORMATION>() as u32;
    info.cb = n;
    (unsafe { K32GetPerformanceInfo(&mut info, n) } != 0).then_some(info)
}

fn process_times(h: HANDLE) -> Option<(u64, u64)> {
    let [mut born, mut exited, mut kernel, mut user] = [FILETIME::default(); 4];
    if unsafe { GetProcessTimes(h, &mut born, &mut exited, &mut kernel, &mut user) } == 0
        || ticks(born) == 0
    {
        return None;
    }
    Some((ticks(born), ticks(kernel) + ticks(user)))
}

fn process_io(h: HANDLE) -> Option<Bytes> {
    let mut io = IO_COUNTERS::default();
    (unsafe { GetProcessIoCounters(h, &mut io) } != 0)
        .then_some(Bytes(io.ReadTransferCount, io.WriteTransferCount))
}

fn process_memory(h: HANDLE) -> Option<(usize, usize)> {
    let n = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
    let mut info = PROCESS_MEMORY_COUNTERS_EX {
        cb: n,
        ..Default::default()
    };
    (unsafe {
        K32GetProcessMemoryInfo(h, (&mut info as *mut PROCESS_MEMORY_COUNTERS_EX).cast(), n)
    } != 0)
        .then_some((info.WorkingSetSize, info.PrivateUsage))
}

fn app_owner(hwnd: HWND) -> Option<u32> {
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0
            || IsWindowVisible(hwnd) == 0
            || hwnd == GetShellWindow()
            || !GetWindow(hwnd, GW_OWNER).is_null()
        {
            return None;
        }
        let ext = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        if ext & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) != 0
            || style & WS_CHILD != 0
            || (style & WS_SYSMENU == 0 && ext & WS_EX_APPWINDOW == 0)
        {
            return None;
        }
        let mut cloaked = 0u32;
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            (&mut cloaked as *mut u32).cast(),
            4,
        ) < 0
            || cloaked != 0
        {
            return None;
        }
        Some(pid)
    }
}

fn windows() -> HashMap<u32, Vec<usize>> {
    unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> i32 {
        if let Some(pid) = app_owner(hwnd) {
            let result = &mut *(data as *mut HashMap<u32, Vec<usize>>);
            result.entry(pid).or_default().push(hwnd as usize);
        }
        1
    }
    let mut result = HashMap::new();
    unsafe {
        EnumWindows(
            Some(collect),
            (&mut result as *mut HashMap<u32, Vec<usize>>) as isize,
        );
    }
    result
}

fn token(h: HANDLE) -> Option<Handle> {
    let mut t = null_mut();
    (unsafe { OpenProcessToken(h, TOKEN_QUERY, &mut t) } != 0).then(|| Handle(t))
}

// TOKEN_USER contains a pointer into this allocation, which must stay put.
struct User(Box<[usize; 32]>);
impl User {
    fn read(token: HANDLE) -> Option<Self> {
        let mut buf = Box::new([0usize; 32]);
        let mut used = 0;
        if unsafe {
            GetTokenInformation(
                token,
                TokenUser,
                buf.as_mut_ptr().cast(),
                size_of::<[usize; 32]>() as u32,
                &mut used,
            )
        } == 0
        {
            return None;
        }
        Some(Self(buf))
    }
    fn sid(&self) -> PSID {
        unsafe { (*self.0.as_ptr().cast::<TOKEN_USER>()).User.Sid }
    }
}

fn session(pid: u32) -> Option<u32> {
    let mut id = 0;
    (unsafe { ProcessIdToSessionId(pid, &mut id) } != 0 && id != 0).then_some(id)
}

struct Owner {
    user: User,
    session: u32,
    windows: PathBuf,
}

fn protected(name: &str) -> bool {
    matches!(
        name,
        "explorer.exe"
            | "applicationframehost.exe"
            | "shellexperiencehost.exe"
            | "startmenuexperiencehost.exe"
            | "searchhost.exe"
            | "searchapp.exe"
            | "textinputhost.exe"
            | "systemsettings.exe"
            | "securityhealthsystray.exe"
            | "lockapp.exe"
            | "runtimebroker.exe"
            | "msedgewebview2.exe"
            | "dwm.exe"
            | "csrss.exe"
            | "svchost.exe"
            | "taskhostw.exe"
            | "wininit.exe"
            | "winlogon.exe"
            | "services.exe"
            | "lsass.exe"
            | "conhost.exe"
            | "nearlymac.exe"
            | "nearly-mac.exe"
            | "nearly_mac.exe"
            | "luma.exe"
    )
}

impl Owner {
    fn current() -> Option<Self> {
        let t = token(unsafe { GetCurrentProcess() })?;
        let mut buf = [0u16; 512];
        let len = unsafe { GetWindowsDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
        if len == 0 || len >= buf.len() {
            return None;
        }
        Some(Self {
            user: User::read(t.0)?,
            session: session(std::process::id())?,
            windows: PathBuf::from(String::from_utf16_lossy(&buf[..len]).to_lowercase()),
        })
    }
    fn allowed(&self, pid: u32, h: HANDLE) -> bool {
        if pid <= 4 || pid == std::process::id() || session(pid) != Some(self.session) {
            return false;
        }
        let mut critical = 1;
        if unsafe { IsProcessCritical(h, &mut critical) } == 0 || critical != 0 {
            return false;
        }
        let Some(t) = token(h) else {
            return false;
        };
        let Some(user) = User::read(t.0) else {
            return false;
        };
        if unsafe { EqualSid(self.user.sid(), user.sid()) } == 0 {
            return false;
        }
        let mut elevated = TOKEN_ELEVATION::default();
        let mut n = 0;
        if unsafe {
            GetTokenInformation(
                t.0,
                TokenElevation,
                (&mut elevated as *mut TOKEN_ELEVATION).cast(),
                size_of::<TOKEN_ELEVATION>() as u32,
                &mut n,
            )
        } == 0
            || elevated.TokenIsElevated != 0
        {
            return false;
        }
        let mut path = [0u16; 1024];
        n = path.len() as u32;
        if unsafe { QueryFullProcessImageNameW(h, 0, path.as_mut_ptr(), &mut n) } == 0 {
            return false;
        }
        let image = String::from_utf16_lossy(&path[..n as usize]).to_lowercase();
        let path = Path::new(&image);
        let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
            return false;
        };
        !protected(name)
            && (!path.starts_with(&self.windows)
                || matches!(
                    name,
                    "notepad.exe" | "mspaint.exe" | "snippingtool.exe" | "charmap.exe" | "calc.exe"
                ))
    }
}

struct Entry {
    pid: u32,
    born: u64,
    ticks: u64,
    io: Option<Bytes>,
    parent: u32,
    row: usize,
    closable: Vec<usize>,
}

struct Frame {
    at: Instant,
    cpu: Option<Cpu>,
    net: Option<Network>,
    entries: HashMap<String, Entry>,
    data: Value,
}

fn process_usage(delta: u64, seconds: f64, cores: u32) -> f64 {
    (100. * delta as f64 / TICKS_PER_SEC / seconds / cores as f64).clamp(0., 100.)
}

fn identity(pid: u32, born: u64) -> String {
    format!("{pid}-{born:016x}")
}

fn collect(old: Option<&Frame>, disk: Option<[f64; 2]>) -> Result<Frame, String> {
    let at = Instant::now();
    let seconds = old
        .map(|f| at.duration_since(f.at).as_secs_f64())
        .unwrap_or_default();
    let cores = unsafe { GetActiveProcessorCount(ALL_PROCESSOR_GROUPS) }.max(1);
    let cpu = Cpu::read();
    let load = old.and_then(|f| cpu?.usage(f.cpu?));
    let net = network();
    let rates = old.and_then(|f| traffic(net.as_ref()?, f.net.as_ref()?, seconds));
    let mem = memory();
    let pages = |field: fn(PERFORMANCE_INFORMATION) -> usize| {
        mem.and_then(|m| field(m).checked_mul(m.PageSize))
    };
    let mut before = FILETIME::default();
    unsafe {
        GetSystemTimeAsFileTime(&mut before);
    }
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snapshot == INVALID_HANDLE_VALUE {
        return Err("Windows 未能获取进程列表".into());
    }
    let snapshot = Handle(snapshot);
    let mut p = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    if unsafe { Process32FirstW(snapshot.0, &mut p) } == 0 {
        return Err("Windows 未能读取进程列表".into());
    }
    let mut apps = windows();
    let owner = Owner::current();
    let mut rows = Vec::new();
    let mut entries = HashMap::new();
    let mut threads = 0u64;
    loop {
        let pid = p.th32ProcessID;
        if pid != 0 {
            let h = process(pid);
            let name =
                String::from_utf16_lossy(p.szExeFile.split(|c| *c == 0).next().unwrap_or_default());
            let name = Path::new(&name)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy();
            let times = h
                .as_ref()
                .and_then(|h| process_times(h.0))
                .filter(|(born, _)| *born <= ticks(before));
            let id = times.map(|(born, _)| identity(pid, born));
            let prev = old.and_then(|f| f.entries.get(id.as_ref()?));
            let used = times
                .and_then(|(_, total)| total.checked_sub(prev?.ticks))
                .map(|delta| process_usage(delta, seconds, cores));
            let io = h.as_ref().and_then(|h| process_io(h.0));
            let per_sec = io
                .and_then(|v| v.delta(prev?.io?))
                .map(|d| d.rates(seconds));
            let ram = h.as_ref().and_then(|h| process_memory(h.0));
            let visible = apps.remove(&pid).unwrap_or_default();
            let can_quit = !visible.is_empty()
                && times.is_some()
                && owner
                    .as_ref()
                    .zip(h.as_ref())
                    .is_some_and(|(o, h)| o.allowed(pid, h.0));
            let row = json!({
                "id":id,"pid":pid,"name":name,"cpu":used,"memory":ram.map(|r|r.0),"private":ram.map(|r|r.1),
                "threads":p.cntThreads,"readRate":per_sec.map(|r|r[0]),"writeRate":per_sec.map(|r|r[1]),
                "readBytes":io.map(|v|v.0),"writeBytes":io.map(|v|v.1),
                "cpuTime":times.map(|(_,v)|v as f64/TICKS_PER_SEC),
                "startedAt":times.and_then(|(v,_)|v.checked_sub(UNIX_OFFSET)).map(|v|v/10000),
                "isApp":!visible.is_empty(),"canQuit":can_quit
            });
            if let (Some(key), Some((born, ticks))) = (id, times) {
                entries.insert(
                    key,
                    Entry {
                        pid,
                        born,
                        ticks,
                        io,
                        parent: p.th32ParentProcessID,
                        row: rows.len(),
                        closable: if can_quit { visible } else { Vec::new() },
                    },
                );
            }
            threads += u64::from(p.cntThreads);
            rows.push(row);
        }
        if unsafe { Process32NextW(snapshot.0, &mut p) } == 0 {
            break;
        }
    }
    let system = json!({
        "cpu":load.map(|v|v[0]),"user":load.map(|v|v[1]),"kernel":load.map(|v|v[2]),
        "idle":load.map(|v|v[3]),"cores":cores,"threads":threads,"processes":rows.len(),
        "memoryTotal":pages(|m|m.PhysicalTotal),"memoryAvailable":pages(|m|m.PhysicalAvailable),
        "memoryUsed":pages(|m|m.PhysicalTotal.saturating_sub(m.PhysicalAvailable)),
        "commit":pages(|m|m.CommitTotal),"commitLimit":pages(|m|m.CommitLimit),
        "uptime":unsafe{GetTickCount64()}/1000,
        "networkIn":rates.map(|r|r[0]),"networkOut":rates.map(|r|r[1]),
        "diskRead":disk.map(|r|r[0]),"diskWrite":disk.map(|r|r[1]),
    });
    let data = json!({"system":system,"processes":rows});
    Ok(Frame {
        at,
        cpu,
        net,
        entries,
        data,
    })
}

struct Monitor {
    previous: Option<Frame>,
    disk: Option<Disk>,
}

static MONITOR: Mutex<Monitor> = Mutex::new(Monitor {
    previous: None,
    disk: None,
});

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    if action == "activity.quit" && data["confirmed"] != true {
        return Err("请先确认退出此应用。".into());
    }
    let mut monitor = MONITOR.lock().unwrap_or_else(|e| e.into_inner());
    if action == "activity.sample" {
        if let Some(f) = &monitor.previous {
            if f.at.elapsed() < Duration::from_millis(400) {
                return Ok(f.data.clone());
            }
        }
        if monitor.disk.is_none() {
            monitor.disk = Disk::open();
        }
        let disk = monitor.disk.as_mut().and_then(Disk::read);
        let frame = collect(monitor.previous.as_ref(), disk)?;
        let result = frame.data.clone();
        monitor.previous = Some(frame);
        return Ok(result);
    }
    if !matches!(action, "activity.details" | "activity.quit") {
        return Err("未知的监视器操作".into());
    }
    let id = data["id"].as_str().ok_or("当前进程不可访问")?;
    let stale = "进程已退出或发生变化，请刷新后重试";
    let frame = monitor.previous.as_ref().ok_or(stale)?;
    let e = frame.entries.get(id).ok_or(stale)?;
    // Keep this process handle open throughout validation and posting. A PID
    // alone cannot authorize an action because Windows reuses it after exit.
    let h = process(e.pid).ok_or(stale)?;
    // The exit FILETIME is undefined for a live process, so check its status
    // separately before servicing either a details or a close request.
    let mut status = 0;
    if process_times(h.0).map(|p| p.0) != Some(e.born)
        || unsafe { GetExitCodeProcess(h.0, &mut status) } == 0
        || status != STILL_ACTIVE as u32
    {
        return Err(stale.into());
    }
    if action == "activity.details" {
        let mut row = frame.data["processes"][e.row].clone();
        let mut handles = 0;
        row["handles"] =
            json!((unsafe { GetProcessHandleCount(h.0, &mut handles) } != 0).then_some(handles));
        row["parentPid"] = json!(e.parent);
        return Ok(row);
    }
    if e.closable.is_empty() || !Owner::current().is_some_and(|o| o.allowed(e.pid, h.0)) {
        return Err("只能请求退出当前用户拥有的普通窗口应用。".into());
    }
    let mut requested = 0;
    for &window in &e.closable {
        let hwnd = window as HWND;
        if app_owner(hwnd) == Some(e.pid) && unsafe { PostMessageW(hwnd, WM_CLOSE, 0, 0) } != 0 {
            requested += 1;
        }
    }
    if requested == 0 {
        return Err("没有可关闭的应用窗口，请刷新后重试。".into());
    }
    Ok(json!({"requested":requested}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_cpu_and_does_not_count_idle_as_kernel_work() {
        let a = Cpu {
            idle: 5,
            kernel: 10,
            user: 30,
        };
        let b = Cpu {
            idle: 65,
            kernel: 90,
            user: 50,
        };
        assert_eq!(b.usage(a), Some([40., 20., 20., 60.]));
        assert!(a.usage(b).is_none());
        assert!(a.usage(a).is_none());
        assert_eq!(process_usage(10_000_000, 1., 4), 25.);
    }

    #[test]
    fn adapter_changes_and_counter_resets_are_not_traffic() {
        let a = Network::from([(1, Bytes(100, 300)), (2, Bytes(400, 200))]);
        let b = Network::from([(1, Bytes(120, 500)), (2, Bytes(460, 400))]);
        assert_eq!(traffic(&b, &a, 2.), Some([40., 200.]));
        assert!(traffic(&a, &b, 2.).is_none());
        assert!(traffic(&a, &Network::new(), 1.).is_none());
    }

    #[test]
    fn requires_confirmed_identity_and_protects_the_shell() {
        assert_ne!(identity(50, 5), identity(50, 6));
        assert!(protected("explorer.exe") && protected("shellexperiencehost.exe"));
        assert!(handle("activity.quit", &json!({"id":"fake"})).is_err());
        assert!(handle("activity.quit", &json!({"id":"fake","confirmed":true})).is_err());
    }

    #[test]
    #[ignore = "Read-only aggregate counters on a Windows desktop"]
    fn system_totals_only() {
        // Do not enumerate process names, windows or per-process activity.
        let mut disk = Disk::open();
        assert!(disk.as_mut().and_then(Disk::read).is_none());
        let cpu = Cpu::read().expect("CPU counters");
        let net = network();
        let mem = memory().expect("memory counters");
        assert!(mem.PhysicalTotal >= mem.PhysicalAvailable && mem.PageSize > 0);
        std::thread::sleep(Duration::from_millis(1100));
        let cpu = Cpu::read().and_then(|v| v.usage(cpu)).expect("CPU load");
        assert!((0.0..=100.0).contains(&cpu[0]));
        let net = network().zip(net).and_then(|(a, b)| traffic(&a, &b, 1.1));
        let io = disk.as_mut().and_then(Disk::read);
        println!(
            "network counters available: {}, disk counters available: {}",
            net.is_some(),
            io.is_some()
        );
    }
}
