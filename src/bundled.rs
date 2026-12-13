//! App-local tools for the offline installer. Never resolve executables via
//! working directory, PATH, a registry command string or a downloaded script.
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io;
use std::os::windows::fs::MetadataExt;
use std::path::{Component, Path, PathBuf};
use windows_sys::{
    w,
    Win32::{Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT, System::Threading::CreateMutexW},
};

pub const SCION_FILE: &str = "scion-0.2.0-windows-x64.zip";
pub const SCION_SHA: &str = "8e74fce35e3a76f7f9c9d8cec28cbc72e6c99333478806dfde55d14b95fb6039";
const PWSH_SHA: &str = "d654a4b483453f5dde56c8529100387e3996023dce1c4b414156fdc0cc44b734";
const SEVEN_SHA: &str = "dc0493429fe28136fcb177a0e77c9875cbb3b0bff5f2f8eeba4df302e98cef76";
const SEVEN_DLL_SHA: &str = "500db9eb17f3c21b729ba41dd02ecfe1823da05028c7e4ba129084cc74cc364e";

fn base() -> Option<PathBuf> {
    Some(std::env::current_exe().ok()?.parent()?.to_owned())
}

fn verified(root: &Path, relative: &str, hash: &str) -> Option<PathBuf> {
    let mut path = root.to_owned();
    for part in Path::new(relative).components() {
        let Component::Normal(name) = part else {
            return None;
        };
        path.push(name);
        let meta = fs::symlink_metadata(&path).ok()?;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return None;
        }
    }
    let mut file = File::open(&path).ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut sha = Sha256::new();
    io::copy(&mut file, &mut sha).ok()?;
    (format!("{:x}", sha.finalize()) == hash).then_some(path)
}

pub fn powershell() -> Option<PathBuf> {
    verified(&base()?, r"runtimes\PowerShell7\pwsh.exe", PWSH_SHA)
}

pub fn seven_zip() -> Option<PathBuf> {
    let root = base()?;
    verified(&root, r"runtimes\7-Zip\7z.dll", SEVEN_DLL_SHA)?;
    verified(&root, r"runtimes\7-Zip\7z.exe", SEVEN_SHA)
}

// Only installed copies block upgrades. Portable users on a different path can
// keep working. Normal single-instance protection still applies at launch.
pub(super) fn installation_lock() -> Option<super::Session> {
    if !base()?.join("runtimes").is_dir() {
        return None;
    }
    let handle =
        unsafe { CreateMutexW(std::ptr::null(), 0, w!("Local\\nearlyMac.PackagedDesktop")) };
    (!handle.is_null()).then(|| super::Session(handle))
}

/// Independent diagnostic bits. This is intentionally read-only, even for
/// missing optional features. No WebView profile or shell window is created.
pub fn check() -> i32 {
    let mut errors = 0;
    if !wry::webview_version().is_ok_and(|v| {
        v.split('.')
            .next()
            .and_then(|n| n.parse::<u32>().ok())
            .is_some_and(|n| n >= 120)
    }) {
        errors |= 1;
    }
    if powershell().is_none() {
        errors |= 2;
    }
    if seven_zip().is_none() {
        errors |= 4;
    }
    if base()
        .and_then(|root| verified(&root, SCION_FILE, SCION_SHA))
        .is_none()
    {
        errors |= 8;
    }
    if crate::store::winget().is_err() {
        errors |= 16;
    }
    errors
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn verify_only_pinned_files_under_the_supplied_root() {
        let exe = std::env::current_exe().unwrap();
        let dir = exe.parent().unwrap();
        let relative = format!("dependency-{}.tmp", std::process::id());
        let path = dir.join(&relative);
        let mut file = File::create_new(&path).unwrap();
        use std::io::Write;
        file.write_all(b"app-local test").unwrap();
        drop(file);
        let sha = format!("{:x}", Sha256::digest(b"app-local test"));
        assert_eq!(verified(dir, &relative, &sha), Some(path.clone()));
        assert!(verified(dir, &relative, PWSH_SHA).is_none());
        assert!(verified(dir, &format!(r"..\{relative}"), &sha).is_none());
        assert!(verified(dir, path.to_str().unwrap(), &sha).is_none());
        fs::remove_file(&path).unwrap();
        assert!(verified(dir, &relative, &sha).is_none());
    }
}
