//! Native file interchange with Explorer. Clipboard handles are never kept
//! open during a filesystem operation or handed to the WebView.
use super::edit::LIMIT;
use serde_json::{json, Value};
use std::{
    mem::size_of,
    path::PathBuf,
    ptr::{null, null_mut},
    thread,
    time::Duration,
};
use windows::Win32::System::Ole::{CF_HDROP, CF_UNICODETEXT, DROPEFFECT_COPY, DROPEFFECT_MOVE};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{GlobalFree, HGLOBAL, HWND},
        System::{DataExchange::*, Memory::*},
        UI::{
            Shell::{DragQueryFileW, CFSTR_PREFERREDDROPEFFECT, DROPFILES},
            WindowsAndMessaging::{CreateWindowExW, DestroyWindow, HWND_MESSAGE},
        },
    },
};

const FILES: u32 = CF_HDROP.0 as u32;
const MAX_BYTES: usize = 32 * 1024 * 1024;
const UNAVAILABLE: &str = "无法访问 Windows 剪贴板，请稍后重试。";

struct Clipboard(HWND);
impl Clipboard {
    fn open() -> Result<Self, String> {
        // EmptyClipboard requires an actual owner for subsequent SetClipboardData.
        let owner = unsafe {
            CreateWindowExW(
                0,
                w!("Static"),
                null(),
                0,
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                null_mut(),
                null_mut(),
                null(),
            )
        };
        if owner.is_null() {
            return Err(UNAVAILABLE.into());
        }
        for _ in 0..10 {
            if unsafe { OpenClipboard(owner) } != 0 {
                return Ok(Self(owner));
            }
            thread::sleep(Duration::from_millis(12));
        }
        unsafe {
            DestroyWindow(owner);
        }
        Err(UNAVAILABLE.into())
    }

    fn empty(&self) -> Result<(), String> {
        if unsafe { EmptyClipboard() } == 0 {
            return Err(UNAVAILABLE.into());
        }
        Ok(())
    }
}
impl Drop for Clipboard {
    fn drop(&mut self) {
        unsafe {
            CloseClipboard();
            DestroyWindow(self.0);
        }
    }
}

struct Block(HGLOBAL);
impl Block {
    fn new(bytes: &[u8]) -> Result<Self, String> {
        if bytes.is_empty() || bytes.len() > MAX_BYTES {
            return Err("剪贴板数据过大".into());
        }
        unsafe {
            let block = Self(GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes.len()));
            if block.0.is_null() {
                return Err(UNAVAILABLE.into());
            }
            let ptr = GlobalLock(block.0);
            if ptr.is_null() {
                return Err(UNAVAILABLE.into());
            }
            ptr.cast::<u8>()
                .copy_from_nonoverlapping(bytes.as_ptr(), bytes.len());
            GlobalUnlock(block.0);
            Ok(block)
        }
    }
    fn send(self, format: u32) -> Result<(), String> {
        if unsafe { SetClipboardData(format, self.0) }.is_null() {
            return Err(UNAVAILABLE.into());
        }
        std::mem::forget(self); // Windows owns the memory after a successful transfer.
        Ok(())
    }
}
impl Drop for Block {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                GlobalFree(self.0);
            }
        }
    }
}

fn effect_format() -> Result<u32, String> {
    let id = unsafe { RegisterClipboardFormatW(CFSTR_PREFERREDDROPEFFECT) };
    if id == 0 {
        Err(UNAVAILABLE.into())
    } else {
        Ok(id)
    }
}

fn unicode(s: &str) -> Vec<u8> {
    s.encode_utf16()
        .chain([0])
        .flat_map(u16::to_le_bytes)
        .collect()
}

fn encode(paths: &[PathBuf]) -> Result<Vec<u8>, String> {
    // DROPFILES followed by a double-NUL-terminated UTF-16 file list.
    let mut bytes = vec![0u8; size_of::<DROPFILES>()];
    bytes[..4].copy_from_slice(&(size_of::<DROPFILES>() as u32).to_le_bytes());
    bytes[std::mem::offset_of!(DROPFILES, fWide)] = 1;
    for path in paths {
        bytes.extend(unicode(path.to_str().ok_or("文件名不可用")?));
        if bytes.len() > MAX_BYTES {
            return Err("选择的项目过多".into());
        }
    }
    bytes.extend([0, 0]);
    Ok(bytes)
}

pub(super) fn write(paths: &[PathBuf], text: bool, cut: bool) -> Result<(), String> {
    // Allocate and validate before replacing the old clipboard.
    if text {
        let lines = paths
            .iter()
            .map(|p| p.to_string_lossy())
            .collect::<Vec<_>>()
            .join("\r\n");
        let content = Block::new(&unicode(&lines))?;
        let clipboard = Clipboard::open()?;
        clipboard.empty()?;
        return content.send(CF_UNICODETEXT.0 as u32);
    }
    write_files(paths, cut, None)
}

fn write_files(paths: &[PathBuf], cut: bool, sequence: Option<u32>) -> Result<(), String> {
    let format = effect_format()?;
    let files = Block::new(&encode(paths)?)?;
    let effect = if cut {
        DROPEFFECT_MOVE
    } else {
        DROPEFFECT_COPY
    };
    let preference = Block::new(&effect.0.to_le_bytes())?;
    let clipboard = Clipboard::open()?;
    if sequence.is_some_and(|id| unsafe { GetClipboardSequenceNumber() } != id) {
        return Ok(());
    }
    clipboard.empty()?;
    files.send(FILES)?;
    preference.send(format)
}

fn cut() -> bool {
    let Ok(format) = effect_format() else {
        return false;
    };
    unsafe {
        let h = GetClipboardData(format);
        if h.is_null() || GlobalSize(h) < 4 {
            return false;
        }
        let ptr = GlobalLock(h);
        if ptr.is_null() {
            return false;
        }
        let flags = ptr.cast::<u32>().read_unaligned();
        GlobalUnlock(h);
        flags & (DROPEFFECT_COPY.0 | DROPEFFECT_MOVE.0) == DROPEFFECT_MOVE.0
    }
}

fn valid_header(bytes: &[u8]) -> bool {
    if bytes.len() < size_of::<DROPFILES>() {
        return false;
    }
    let offset = u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize;
    if offset < size_of::<DROPFILES>() || offset >= bytes.len() {
        return false;
    }
    let data = &bytes[offset..];
    let wide = std::mem::offset_of!(DROPFILES, fWide);
    if bytes[wide..wide + 4] != [0; 4] {
        offset % 2 == 0 && data.windows(4).step_by(2).any(|s| s == [0; 4])
    } else {
        data.windows(2).any(|s| s == [0; 2])
    }
}

fn file_list() -> Result<(HGLOBAL, u32), String> {
    unsafe {
        let handle = GetClipboardData(FILES);
        if handle.is_null() {
            return Err("剪贴板中没有文件".into());
        }
        let len = GlobalSize(handle);
        if len > MAX_BYTES {
            return Err("剪贴板数据过大".into());
        }
        let ptr = GlobalLock(handle);
        if ptr.is_null() {
            return Err(UNAVAILABLE.into());
        }
        let valid = valid_header(std::slice::from_raw_parts(ptr.cast::<u8>(), len));
        GlobalUnlock(handle);
        if !valid {
            return Err("剪贴板文件格式无效".into());
        }
        let count = DragQueryFileW(handle, u32::MAX, null_mut(), 0);
        if count == 0 || count as usize > LIMIT {
            return Err(format!("请选择 1 到 {LIMIT} 个项目"));
        }
        Ok((handle, count))
    }
}

pub(super) fn status() -> Result<Value, String> {
    if unsafe { IsClipboardFormatAvailable(FILES) } == 0 {
        return Ok(json!({"hasFiles":false,"count":0,"cut":false}));
    }
    let _clipboard = Clipboard::open()?;
    let (_, count) = file_list()?;
    Ok(json!({"hasFiles":true,"count":count,"cut":cut()}))
}

pub(super) fn read() -> Result<(Vec<String>, bool, u32), String> {
    let _clipboard = Clipboard::open()?;
    let (handle, count) = file_list()?;
    let mut paths = Vec::new();
    for i in 0..count {
        let n = unsafe { DragQueryFileW(handle, i, null_mut(), 0) };
        if !(1..=32767).contains(&n) {
            return Err("无效的剪贴板文件名".into());
        }
        let mut path = vec![0u16; n as usize + 1];
        if unsafe { DragQueryFileW(handle, i, path.as_mut_ptr(), n + 1) } != n {
            return Err("无法读取剪贴板路径".into());
        }
        paths.push(String::from_utf16(&path[..n as usize]).map_err(|_| "无效的剪贴板路径")?);
    }
    Ok((paths, cut(), unsafe { GetClipboardSequenceNumber() }))
}

pub(super) fn remove_moved(sequence: u32, remaining: &[PathBuf], originally_cut: bool) {
    if sequence == 0 {
        return;
    }
    if !remaining.is_empty() {
        // Let the user retry only the failed subset, preserving Explorer's
        // original cut/copy intention. Never overwrite a newer clipboard.
        let _ = write_files(remaining, originally_cut, Some(sequence));
        return;
    }
    if let Ok(clipboard) = Clipboard::open() {
        // Never clear a newer selection copied during a long file operation.
        if unsafe { GetClipboardSequenceNumber() } == sequence {
            let _ = clipboard.empty();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn file_block_layout_and_terminators() {
        let bytes = encode(&[PathBuf::from(r"C:\版面\一.txt"), PathBuf::from(r"D:\2")]).unwrap();
        assert!(valid_header(&bytes));
        let payload: Vec<_> = bytes[size_of::<DROPFILES>()..]
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        assert_eq!(
            String::from_utf16(&payload).unwrap(),
            "C:\\版面\\一.txt\0D:\\2\0\0"
        );
        assert!(!valid_header(&bytes[..bytes.len() - 2]));
        assert!(!valid_header(&[0; 32]));
    }
}
