//! Resolve a real PowerShell 7 executable without searching PATH or cwd.
use super::{execute, wide};
use serde_json::Value;
use std::{
    ffi::OsString,
    os::windows::ffi::{OsStrExt, OsStringExt},
    path::PathBuf,
    ptr::null_mut,
};
use windows_sys::{
    core::GUID,
    Win32::{Storage::FileSystem::*, System::Com::CoTaskMemFree, UI::Shell::*},
};

fn folder(id: &GUID) -> Option<PathBuf> {
    let mut raw = null_mut();
    unsafe {
        if SHGetKnownFolderPath(id, 0, null_mut(), &mut raw) < 0 || raw.is_null() {
            return None;
        }
        let mut len = 0;
        while *raw.add(len) != 0 {
            len += 1;
        }
        let name = OsString::from_wide(std::slice::from_raw_parts(raw, len));
        CoTaskMemFree(raw.cast());
        Some(PathBuf::from(name))
    }
}

fn version_seven(path: &[u16]) -> bool {
    unsafe {
        let size = GetFileVersionInfoSizeW(path.as_ptr(), null_mut());
        if size == 0 || size > 1_048_576 {
            return false;
        }
        let mut info = vec![0u8; size as usize];
        let mut raw = null_mut();
        let mut len = 0;
        if GetFileVersionInfoW(path.as_ptr(), 0, size, info.as_mut_ptr().cast()) == 0
            || VerQueryValueW(
                info.as_ptr().cast(),
                wide("\\").as_ptr(),
                &mut raw,
                &mut len,
            ) == 0
            || raw.is_null()
            || (len as usize) < size_of::<VS_FIXEDFILEINFO>()
        {
            return false;
        }
        let flags = raw.cast::<VS_FIXEDFILEINFO>().read_unaligned();
        flags.dwSignature == 0xfeef04bd && flags.dwFileVersionMS >> 16 == 7
    }
}

fn executable() -> Result<Vec<u16>, String> {
    if let Some(exe) = crate::bundled::powershell() {
        let path: Vec<u16> = exe.as_os_str().encode_wide().chain([0]).collect();
        if version_seven(&path) {
            return Ok(path);
        }
    }
    for (root, relative) in [
        (FOLDERID_ProgramFiles, r"PowerShell\7\pwsh.exe"),
        (FOLDERID_ProgramFilesX86, r"PowerShell\7\pwsh.exe"),
        (FOLDERID_LocalAppData, r"Programs\PowerShell\7\pwsh.exe"),
        (FOLDERID_LocalAppData, r"Microsoft\WindowsApps\pwsh.exe"),
        (FOLDERID_Profile, r"scoop\apps\pwsh\current\pwsh.exe"),
        (FOLDERID_Profile, r".dotnet\tools\pwsh.exe"),
        (
            FOLDERID_Profile,
            r".cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe",
        ),
    ] {
        let Some(base) = folder(&root) else { continue };
        let path: Vec<u16> = base
            .join(relative)
            .as_os_str()
            .encode_wide()
            .chain([0])
            .collect();
        let attr = unsafe { GetFileAttributesW(path.as_ptr()) };
        if attr == INVALID_FILE_ATTRIBUTES || attr & FILE_ATTRIBUTE_DIRECTORY != 0 {
            continue;
        }
        // The Microsoft Store's execution alias is a reparse point and has no
        // version resource. Accept it only at Windows' designated alias path.
        if version_seven(&path)
            || (relative == r"Microsoft\WindowsApps\pwsh.exe"
                && attr & FILE_ATTRIBUTE_REPARSE_POINT != 0)
        {
            return Ok(path);
        }
    }
    Err("未找到 PowerShell 7。请重新运行 nearlyMac 安装包进行修复，或安装 PowerShell 7。".into())
}

pub(super) fn open() -> Result<Value, String> {
    let path = executable()?;
    execute(SHELLEXECUTEINFOW {
        lpFile: path.as_ptr(),
        ..Default::default()
    })
}
