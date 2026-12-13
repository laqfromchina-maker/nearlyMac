//! A short-lived profile per invocation. No capability SIDs, inherited tokens,
//! Windows shell integration or fallback to an ordinary user process.
use super::*;
use std::ffi::OsStr;
use std::os::windows::{
    ffi::OsStrExt,
    io::{AsRawHandle, FromRawHandle, OwnedHandle},
};
use std::ptr::null;
use windows_sys::Win32::{
    Foundation::{
        LocalFree, SetHandleInformation, HANDLE, HANDLE_FLAG_INHERIT, WAIT_OBJECT_0, WAIT_TIMEOUT,
    },
    Security::{Authorization::*, Isolation::*, *},
    Storage::FileSystem::{FILE_GENERIC_EXECUTE, FILE_GENERIC_READ},
    System::{JobObjects::*, SystemInformation::GetSystemWindowsDirectoryW, Threading::*},
};

fn wide(s: impl AsRef<OsStr>) -> Vec<u16> {
    s.as_ref().encode_wide().chain([0]).collect()
}
fn err(context: &str) -> String {
    format!("{context} · {}", io::Error::last_os_error())
}
unsafe fn owned(handle: HANDLE, context: &str) -> Result<OwnedHandle, String> {
    if handle.is_null() {
        return Err(err(context));
    }
    Ok(OwnedHandle::from_raw_handle(handle))
}
struct Local(*mut std::ffi::c_void);
impl Drop for Local {
    fn drop(&mut self) {
        unsafe {
            LocalFree(self.0);
        }
    }
}
struct Profile {
    name: Vec<u16>,
    sid: PSID,
}
impl Drop for Profile {
    fn drop(&mut self) {
        unsafe {
            FreeSid(self.sid);
            DeleteAppContainerProfile(self.name.as_ptr());
        }
    }
}
impl Profile {
    fn new(name: &str) -> Result<Self, String> {
        let name = wide(name);
        let mut sid = null_mut();
        let result = unsafe {
            CreateAppContainerProfile(
                name.as_ptr(),
                windows_sys::w!("nearlyMac · Mac 应用试运行"),
                windows_sys::w!("Scion offline"),
                null(),
                0,
                &mut sid,
            )
        };
        if result < 0 || sid.is_null() {
            return Err(format!("无法创建临时 AppContainer · 0x{result:08X}"));
        }
        Ok(Self { name, sid })
    }
    fn home(&self) -> Result<PathBuf, String> {
        unsafe {
            let mut sid = null_mut();
            if ConvertSidToStringSidW(self.sid, &mut sid) == 0 {
                return Err(err("无法读取容器标识"));
            }
            let _sid = Local(sid.cast());
            let mut p = null_mut();
            let result = GetAppContainerFolderPath(sid, &mut p);
            if result < 0 || p.is_null() {
                return Err(format!("无法打开容器工作区 · 0x{result:08X}"));
            }
            let mut n = 0;
            while *p.add(n) != 0 {
                n += 1;
            }
            let dir = PathBuf::from(OsString::from_wide(std::slice::from_raw_parts(p, n)));
            CoTaskMemFree(p.cast());
            if !local(&dir) {
                return Err("容器目录需要本地磁盘".into());
            }
            let home = dir.join("LocalState");
            fs::create_dir_all(&home).map_err(|e| e.to_string())?;
            Ok(home)
        }
    }

    /// The caller passes only its own freshly created session. Preserve inherited
    /// ACLs and grant read/execute only, never modify the library or originals.
    fn share_trial(&self, dir: &Path) -> Result<(), String> {
        let path = wide(dir);
        unsafe {
            let mut previous = null_mut();
            let mut sd = null_mut();
            let status = GetNamedSecurityInfoW(
                path.as_ptr(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                null_mut(),
                null_mut(),
                &mut previous,
                null_mut(),
                &mut sd,
            );
            if status != 0 {
                return Err(format!("无法检查试运行目录权限 · {status}"));
            }
            let _sd = Local(sd);
            let grant = EXPLICIT_ACCESS_W {
                grfAccessPermissions: FILE_GENERIC_READ | FILE_GENERIC_EXECUTE,
                grfAccessMode: GRANT_ACCESS,
                grfInheritance: SUB_CONTAINERS_AND_OBJECTS_INHERIT,
                Trustee: TRUSTEE_W {
                    TrusteeForm: TRUSTEE_IS_SID,
                    TrusteeType: TRUSTEE_IS_UNKNOWN,
                    ptstrName: self.sid.cast(),
                    ..Default::default()
                },
            };
            let mut acl = null_mut();
            let status = SetEntriesInAclW(1, &grant, previous, &mut acl);
            if status != 0 {
                return Err(format!("无法生成试运行目录权限 · {status}"));
            }
            let _acl = Local(acl.cast());
            let status = SetNamedSecurityInfoW(
                path.as_ptr(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                null_mut(),
                null_mut(),
                acl,
                null(),
            );
            if status != 0 {
                return Err(format!("无法授权容器读取试运行文件 · {status}"));
            }
        }
        Ok(())
    }
    fn verify(&self, process: HANDLE) -> Result<(), String> {
        unsafe {
            let mut h = null_mut();
            if OpenProcessToken(process, TOKEN_QUERY, &mut h) == 0 {
                return Err(err("无法获取试运行令牌"));
            }
            let token = owned(h, "无法检查试运行令牌")?;
            // Use an aligned buffer, and keep it alive until after comparing the SID.
            let mut buffer = [0usize; 256];
            let mut read = 0;
            for ty in [TokenIsAppContainer, TokenAppContainerSid, TokenCapabilities] {
                if GetTokenInformation(
                    token.as_raw_handle(),
                    ty,
                    buffer.as_mut_ptr().cast(),
                    size_of_val(&buffer) as u32,
                    &mut read,
                ) == 0
                {
                    return Err(err("无法验证容器令牌"));
                }
                let ok = if ty == TokenIsAppContainer {
                    read >= 4 && *buffer.as_ptr().cast::<u32>() == 1
                } else if ty == TokenAppContainerSid {
                    let p = (*buffer.as_ptr().cast::<TOKEN_APPCONTAINER_INFORMATION>())
                        .TokenAppContainer;
                    read >= size_of::<TOKEN_APPCONTAINER_INFORMATION>() as u32
                        && !p.is_null()
                        && EqualSid(p, self.sid) != 0
                } else {
                    read >= 4 && (*buffer.as_ptr().cast::<TOKEN_GROUPS>()).GroupCount == 0
                };
                if !ok {
                    return Err("未能验证无网络权限的隔离令牌，已取消启动".into());
                }
            }
        }
        Ok(())
    }
}

struct Attributes(Vec<usize>);
impl Attributes {
    fn new() -> Result<Self, String> {
        let mut bytes = 0;
        unsafe {
            InitializeProcThreadAttributeList(null_mut(), 3, 0, &mut bytes);
            if bytes == 0 || bytes > 65536 {
                return Err(err("无法准备启动参数"));
            }
            let mut data = vec![0usize; bytes.div_ceil(size_of::<usize>())];
            if InitializeProcThreadAttributeList(data.as_mut_ptr().cast(), 3, 0, &mut bytes) == 0 {
                return Err(err("无法初始化启动参数"));
            }
            Ok(Self(data))
        }
    }
    fn ptr(&mut self) -> LPPROC_THREAD_ATTRIBUTE_LIST {
        self.0.as_mut_ptr().cast()
    }
    unsafe fn add<T>(&mut self, attr: u32, data: &T) -> Result<(), String> {
        if UpdateProcThreadAttribute(
            self.ptr(),
            0,
            attr as usize,
            (data as *const T).cast(),
            size_of::<T>(),
            null_mut(),
            null(),
        ) == 0
        {
            return Err(err("Windows 不支持所需的隔离措施"));
        }
        Ok(())
    }
}
impl Drop for Attributes {
    fn drop(&mut self) {
        unsafe { DeleteProcThreadAttributeList(self.ptr()) }
    }
}

fn restricted_job() -> Result<OwnedHandle, String> {
    unsafe {
        let job = owned(CreateJobObjectW(null(), null()), "无法创建试运行作业")?;
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION
            | JOB_OBJECT_LIMIT_ACTIVE_PROCESS
            | JOB_OBJECT_LIMIT_JOB_MEMORY;
        limits.BasicLimitInformation.ActiveProcessLimit = 12;
        limits.JobMemoryLimit = 1536 * MB;
        let ui = JOBOBJECT_BASIC_UI_RESTRICTIONS {
            UIRestrictionsClass: JOB_OBJECT_UILIMIT_READCLIPBOARD
                | JOB_OBJECT_UILIMIT_WRITECLIPBOARD
                | JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS
                | JOB_OBJECT_UILIMIT_DISPLAYSETTINGS
                | JOB_OBJECT_UILIMIT_EXITWINDOWS
                | JOB_OBJECT_UILIMIT_DESKTOP,
        };
        if SetInformationJobObject(
            job.as_raw_handle(),
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            size_of_val(&limits) as u32,
        ) == 0
            || SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectBasicUIRestrictions,
                (&ui as *const JOBOBJECT_BASIC_UI_RESTRICTIONS).cast(),
                size_of_val(&ui) as u32,
            ) == 0
        {
            return Err(err("无法设置试运行作业限制"));
        }
        Ok(job)
    }
}
fn environment(home: &Path, arch: &str) -> Result<Vec<u16>, String> {
    let mut buffer = [0u16; 512];
    let n =
        unsafe { GetSystemWindowsDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if n == 0 || n >= buffer.len() {
        return Err(err("无法定位 Windows 系统目录"));
    }
    let system = String::from_utf16_lossy(&buffer[..n]);
    let home = home.display().to_string();
    // Fresh environment block. No inherited accounts, proxy settings or keys.
    let trace = if cfg!(test) && std::env::var("NEARLYMAC_SCION_TRACE").as_deref() == Ok("1") {
        "SCION_TRACE=1\0"
    } else {
        ""
    };
    let target = match arch {
        "arm64" => "SCION_ARCH=arm64\0",
        "x86_64" => "SCION_ARCH=x86_64\0",
        _ => "",
    };
    Ok(wide(format!("APPDATA={home}\0HOME={home}\0LOCALAPPDATA={home}\0PATH={system}\\System32;{system}\0{target}SCION_AUDIO_NULL=1\0SCION_LOCATION=off\0{trace}SystemRoot={system}\0TEMP={home}\0TMP={home}\0USERPROFILE={home}\0windir={system}\0")))
}
fn drain(mut pipe: io::PipeReader) -> String {
    let mut bytes = Vec::new();
    let mut buf = [0u8; 8192];
    let mut skipped = false;
    while let Ok(n) = pipe.read(&mut buf) {
        if n == 0 {
            break;
        }
        bytes.extend_from_slice(&buf[..n]);
        // Keep the first diagnostic and recent error lines, even for noisy programs.
        if bytes.len() > 24 * 1024 {
            bytes.drain(4096..bytes.len() - 12288);
            skipped = true;
        }
    }
    if skipped {
        bytes.splice(4096..4096, b"\n...\n".iter().copied());
    }
    String::from_utf8_lossy(&bytes)
        .chars()
        .filter(|c| !c.is_control() || *c == '\n')
        .collect()
}

pub(super) fn run(trial: &Trial, exe: &Path, app: &Path, max: Duration, arch: &str) -> Reply {
    let profile = Profile::new(&trial.name)?;
    let home = profile.home()?;
    profile.share_trial(&trial.root)?;
    let job = restricted_job()?;
    let (stdout, writer) = io::pipe().map_err(|e| e.to_string())?;
    let (reader, stdin) = io::pipe().map_err(|e| e.to_string())?;
    drop(stdin);
    let inherited = [reader.as_raw_handle(), writer.as_raw_handle()];
    let capabilities = SECURITY_CAPABILITIES {
        AppContainerSid: profile.sid,
        ..Default::default()
    };
    let job_list = [job.as_raw_handle()];
    let mut attrs = Attributes::new()?;
    let mut info = STARTUPINFOEXW::default();
    let mut pi = PROCESS_INFORMATION::default();
    let exe_w = wide(exe);
    let mut args = wide(format!("\"{}\" \"{}\"", exe.display(), app.display()));
    let env = environment(&home, arch)?;
    let cwd = wide(&home);
    let process;
    let thread;
    unsafe {
        for handle in inherited {
            if SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) == 0 {
                return Err(err("无法准备试运行管道"));
            }
        }
        attrs.add(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &capabilities)?;
        attrs.add(PROC_THREAD_ATTRIBUTE_JOB_LIST, &job_list)?;
        attrs.add(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, &inherited)?;
        info.lpAttributeList = attrs.ptr();
        info.StartupInfo.cb = size_of_val(&info) as u32;
        info.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        info.StartupInfo.hStdInput = inherited[0];
        info.StartupInfo.hStdOutput = inherited[1];
        info.StartupInfo.hStdError = inherited[1];
        let flags = EXTENDED_STARTUPINFO_PRESENT
            | CREATE_SUSPENDED
            | CREATE_NO_WINDOW
            | CREATE_UNICODE_ENVIRONMENT
            | CREATE_DEFAULT_ERROR_MODE;
        if CreateProcessW(
            exe_w.as_ptr(),
            args.as_mut_ptr(),
            null(),
            null(),
            1,
            flags,
            env.as_ptr().cast(),
            cwd.as_ptr(),
            &info.StartupInfo,
            &mut pi,
        ) == 0
        {
            return Err(err("无法在 AppContainer 内启动 Scion"));
        }
        process = owned(pi.hProcess, "无法读取隔离进程")?;
        thread = owned(pi.hThread, "无法读取隔离线程")?;
        let mut inside = 0;
        if IsProcessInJob(pi.hProcess, job.as_raw_handle(), &mut inside) == 0 || inside == 0 {
            TerminateProcess(pi.hProcess, 1);
            return Err("未验证试运行作业，已中止".into());
        }
        profile.verify(pi.hProcess)?;
    }
    drop(attrs);
    drop(writer);
    drop(reader);
    let (send, log) = mpsc::sync_channel(1);
    thread::spawn(move || {
        let _ = send.send(drain(stdout));
    });
    let started = Instant::now();
    if cancelled() {
        return Err("试运行已取消".into());
    }
    if unsafe { ResumeThread(thread.as_raw_handle()) } == u32::MAX {
        return Err(err("无法恢复试运行线程"));
    }
    phase("Scion 已启动，正在检查应用响应…");
    let mut code = 0;
    let result = loop {
        match unsafe { WaitForSingleObject(process.as_raw_handle(), 100) } {
            WAIT_OBJECT_0 => {
                if unsafe { GetExitCodeProcess(process.as_raw_handle(), &mut code) } == 0 {
                    return Err(err("无法获取试运行结果"));
                }
                break if code == 0 { "exited" } else { "failed" };
            }
            WAIT_TIMEOUT => {
                if cancelled() {
                    break "stopped";
                }
                if started.elapsed() >= max {
                    break "timeout";
                }
            }
            _ => return Err(err("无法跟踪试运行进程")),
        }
    };
    unsafe {
        TerminateJobObject(job.as_raw_handle(), 1);
        WaitForSingleObject(process.as_raw_handle(), 2500);
    }
    drop(thread);
    drop(process);
    drop(job);
    let mut text = log.recv_timeout(Duration::from_secs(2)).unwrap_or_default();
    for (path, label) in [(&trial.root, "<nearlyMac>"), (&home, "<Home>")] {
        let full = path.to_string_lossy();
        let posix = full.replace('\\', "/");
        text = text.replace(&*full, label).replace(&posix, label);
        if posix.len() > 3 && posix.as_bytes()[1] == b':' {
            for drive in [posix[..1].to_lowercase(), posix[..1].to_uppercase()] {
                text = text.replace(&format!("/{drive}{}", &posix[2..]), label);
            }
        }
    }
    Ok(
        json!({"result":result,"ms":started.elapsed().as_millis(),"exitCode":if result=="stopped"||result=="timeout"{String::new()}else{format!("0x{code:08X}")},"diagnostic":text,"isolated":true}),
    )
}
