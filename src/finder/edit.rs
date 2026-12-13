//! Finder edit commands. Clipboard payloads receive the same path validation
//! as selections made directly in Finder. No command interpreter is involved.
use super::{clipboard, io_message, local_path, places, valid_name, wide};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs, io,
    mem::size_of,
    path::{Path, PathBuf},
    ptr::{null, null_mut},
};
use windows::{
    core::PCWSTR,
    Win32::{
        System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
        UI::Shell::*,
    },
};
use windows_sys::Win32::{
    Storage::FileSystem::{GetDriveTypeW, MoveFileExW},
    UI::Shell::{SHObjectProperties, SHQueryRecycleBinW, SHOP_FILEPATH, SHQUERYRBINFO},
};

pub(super) const LIMIT: usize = 4096;

fn checked(input: &str) -> Result<PathBuf, String> {
    if input.split(['\\', '/']).any(|s| matches!(s, "." | "..")) {
        return Err("文件路径不能包含相对目录".into());
    }
    let path = local_path(input)?;
    // Reject links in the path too. An ancestor junction must not redirect
    // edits into another volume or defeat source/destination comparisons.
    let mut ancestors: Vec<_> = path.ancestors().collect();
    ancestors.reverse();
    for ancestor in ancestors.into_iter().skip(1) {
        let meta = fs::symlink_metadata(ancestor).map_err(io_message)?;
        if meta.is_symlink() || fs::read_link(ancestor).is_ok() {
            return Err("请直接选择实际文件或目录，不能通过链接或目录联接操作。".into());
        }
    }
    Ok(path)
}

fn key(path: &Path) -> Result<PathBuf, String> {
    // Compare canonical paths component by component, resolving 8.3 aliases.
    let absolute = fs::canonicalize(path).map_err(io_message)?;
    Ok(PathBuf::from(absolute.to_string_lossy().to_lowercase()))
}

fn protected() -> Vec<PathBuf> {
    let locations = places();
    let mut result = Vec::new();
    if let Some(paths) = locations.as_object() {
        for path in paths.values().filter_map(Value::as_str) {
            if let Ok(id) = key(Path::new(path)) {
                result.push(id);
            }
        }
    }
    result
}

fn selection(input: &[String], destructive: bool, roots: bool) -> Result<Vec<PathBuf>, String> {
    if input.is_empty() || input.len() > LIMIT {
        return Err(format!("请选择 1 到 {LIMIT} 个项目"));
    }
    let protected = if destructive { protected() } else { Vec::new() };
    let mut ids = HashSet::new();
    let mut paths = Vec::new();
    for input in input {
        let path = checked(input)?;
        if !roots && path.file_name().is_none() {
            return Err("不能对整个驱动器执行此操作".into());
        }
        let id = key(&path)?;
        if protected.iter().any(|base| base.starts_with(&id)) {
            return Err("不能移动、重命名或移除系统和 nearlyMac 的基础文件夹。".into());
        }
        if ids.insert(id) {
            paths.push(path);
        }
    }
    if !roots
        && ids
            .iter()
            .any(|p| p.ancestors().skip(1).any(|a| ids.contains(a)))
    {
        return Err("请选择文件夹或其中的项目，不能同时操作两者。".into());
    }
    Ok(paths)
}

fn selected(data: &Value, destructive: bool, roots: bool) -> Result<Vec<PathBuf>, String> {
    if let Some(values) = data["paths"].as_array() {
        if values.len() > LIMIT {
            return Err(format!("一次最多选择 {LIMIT} 个项目"));
        }
        let args = values
            .iter()
            .map(|p| p.as_str().map(str::to_owned).ok_or("无效路径"))
            .collect::<Result<Vec<_>, _>>()?;
        selection(&args, destructive, roots)
    } else {
        selection(
            &[data["path"].as_str().ok_or("未选择项目")?.to_owned()],
            destructive,
            roots,
        )
    }
}

fn response(count: usize, paths: &[PathBuf], errors: Vec<String>, moved: bool) -> Value {
    json!({"count":count,"paths":paths,"failed":errors.len(),"errors":errors.into_iter().take(10).collect::<Vec<_>>(),"moved":moved})
}

fn finish(paths: Vec<PathBuf>, errors: Vec<String>, moved: bool) -> Result<Value, String> {
    if paths.is_empty() && !errors.is_empty() {
        return Err(errors[0].clone());
    }
    Ok(response(paths.len(), &paths, errors, moved))
}

fn available(parent: &Path, name: &str, directory: bool) -> Result<PathBuf, String> {
    if !valid_name(name) {
        return Err("无效的文件名".into());
    }
    let ext = if directory {
        0
    } else {
        Path::new(name)
            .extension()
            .and_then(|s| s.to_str())
            .map_or(0, |s| s.len() + 1)
    };
    let (base, ext) = name.split_at(name.len() - ext);
    for n in 0..10_000 {
        let candidate = if n == 0 {
            name.to_owned()
        } else {
            let suffix = format!(" ({n}){ext}");
            let mut size = suffix.encode_utf16().count();
            let stem: String = base
                .chars()
                .take_while(|c| {
                    size += c.len_utf16();
                    size <= 255
                })
                .collect();
            if stem.is_empty() {
                return Err("文件名太长，无法生成副本名称".into());
            }
            stem + &suffix
        };
        let path = parent.join(candidate);
        match fs::symlink_metadata(&path) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(path),
            Err(e) => return Err(io_message(e)),
            Ok(_) => continue,
        }
    }
    Err("同名副本过多".into())
}

fn rename(data: &Value) -> Result<Value, String> {
    let sources = selected(data, true, false)?;
    if sources.len() != 1 {
        return Err("请只选择一个要重命名的项目".into());
    }
    let source = &sources[0];
    let name = data["name"]
        .as_str()
        .filter(|name| valid_name(name))
        .ok_or("请输入有效的单个文件名")?;
    let dest = source.with_file_name(name);
    if source != &dest {
        let from = wide(&source.to_string_lossy());
        let to = wide(&dest.to_string_lossy());
        // std::fs::rename can replace another file. Explicit flags 0 forbid it.
        if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } == 0 {
            return Err(io_message(io::Error::last_os_error()));
        }
    }
    Ok(response(1, &[dest], Vec::new(), false))
}

fn shell_item(path: &Path) -> Result<IShellItem, String> {
    let path = wide(&path.to_string_lossy());
    unsafe { SHCreateItemFromParsingName(PCWSTR(path.as_ptr()), None) }
        .map_err(|e| format!("Windows 无法访问此项目（{e}）"))
}

fn operation(flags: FILEOPERATION_FLAGS) -> Result<IFileOperation, String> {
    let op: IFileOperation =
        unsafe { CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER) }
            .map_err(|e| e.to_string())?;
    unsafe {
        op.SetOperationFlags(
            flags | FOF_ALLOWUNDO | FOF_NO_CONNECTED_ELEMENTS | FOF_NORECURSEREPARSE,
        )
    }
    .map_err(|e| e.to_string())?;
    Ok(op)
}

fn perform(op: &IFileOperation) -> Result<(), String> {
    unsafe {
        op.PerformOperations().map_err(|e| e.to_string())?;
        if op
            .GetAnyOperationsAborted()
            .map_err(|e| e.to_string())?
            .as_bool()
        {
            return Err("操作已取消或未完成。".into());
        }
    }
    Ok(())
}

fn copy_item(source: &Path, parent: &Path, moving: bool) -> Result<PathBuf, String> {
    let directory = fs::metadata(source).map_err(io_message)?.is_dir();
    let parent_id = key(parent)?;
    let source_id = key(source)?;
    if directory && parent_id.starts_with(&source_id) {
        return Err("不能把文件夹复制或移动到自身或其子目录中。".into());
    }
    if moving && source_id.parent() == Some(&parent_id) {
        return Ok(source.to_path_buf());
    }
    let name = source
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("无效文件名")?;
    let target = available(parent, name, directory)?;
    let target_name = wide(&target.file_name().unwrap().to_string_lossy());
    let from = shell_item(source)?;
    let to = shell_item(parent)?;
    // Let Explorer perform cross-volume moves. Even if another writer races
    // our numbered name, the shell must rename the collision, never overwrite.
    let op = operation(FOF_RENAMEONCOLLISION | FOFX_PRESERVEFILEEXTENSIONS | FOF_NOCONFIRMMKDIR)?;
    unsafe {
        if moving {
            op.MoveItem(&from, &to, PCWSTR(target_name.as_ptr()), None)
        } else {
            op.CopyItem(&from, &to, PCWSTR(target_name.as_ptr()), None)
        }
    }
    .map_err(|e| e.to_string())?;
    perform(&op)?;
    if !target.try_exists().map_err(io_message)?
        || (moving && source.try_exists().map_err(io_message)?)
    {
        return Err("未确认操作完成，请刷新查看。".into());
    }
    Ok(target)
}

fn transfer(data: &Value, paste: bool) -> Result<Value, String> {
    let (parent, paths, moving, sequence, cut) = if paste {
        let parent = checked(data["path"].as_str().ok_or("缺少目标文件夹")?)?;
        if !parent.is_dir() {
            return Err("请选择目标文件夹。".into());
        }
        let (raw, cut, sequence) = clipboard::read()?;
        let moving = cut || data["move"] == true;
        (
            Some(parent),
            selection(&raw, moving, false)?,
            moving,
            sequence,
            cut,
        )
    } else {
        (None, selected(data, false, false)?, false, 0, false)
    };
    let mut results = Vec::new();
    let mut errors = Vec::new();
    let mut remaining = Vec::new();
    for source in paths {
        let dest = parent
            .as_deref()
            .or_else(|| source.parent())
            .ok_or("缺少目标目录")?;
        match copy_item(&source, dest, moving) {
            Ok(path) => results.push(path),
            Err(e) => {
                errors.push(format!("{}，{e}", source.display()));
                remaining.push(source);
            }
        }
    }
    if moving && !results.is_empty() {
        clipboard::remove_moved(sequence, &remaining, cut);
    }
    finish(results, errors, moving)
}

fn trash(data: &Value) -> Result<Value, String> {
    if data["confirmed"] != true {
        return Err("请先确认移到回收站。".into());
    }
    let sources = selected(data, true, false)?;
    // Keep Windows' own warnings enabled. Never fall back to permanent deletion.
    let op = operation(FOFX_RECYCLEONDELETE | FOF_WANTNUKEWARNING)?;
    let mut volumes = HashSet::new();
    for source in &sources {
        let root = source.ancestors().last().ok_or("无效的驱动器")?;
        if volumes.insert(root) {
            let drive = wide(&root.to_string_lossy());
            let mut info = SHQUERYRBINFO {
                cbSize: size_of::<SHQUERYRBINFO>() as u32,
                ..Default::default()
            };
            if unsafe { GetDriveTypeW(drive.as_ptr()) } != 3
                || unsafe { SHQueryRecycleBinW(drive.as_ptr(), &mut info) } < 0
            {
                return Err("此驱动器的回收站不可用，未移除文件。".into());
            }
        }
        let item = shell_item(source)?;
        unsafe { op.DeleteItem(&item, None) }.map_err(|e| e.to_string())?;
    }
    let result = perform(&op);
    let count = sources
        .iter()
        .filter(|p| matches!(p.try_exists(), Ok(false)))
        .count();
    if count == 0 {
        return Err(result
            .err()
            .unwrap_or_else(|| "没有项目移到回收站。".into()));
    }
    let failed = sources.len() - count;
    Ok(
        json!({"count":count,"paths":[],"failed":failed,"moved":false,
        "errors":if failed>0 {vec![format!("有 {failed} 个项目未移到回收站。")]} else {vec![]}}),
    )
}

pub(super) fn handle(action: &str, data: &Value) -> Result<Value, String> {
    match action {
        "finder.clipboard" => clipboard::status(),
        "finder.copy" | "finder.cut" | "finder.copyPath" => {
            let cut = action == "finder.cut" || (action == "finder.copy" && data["cut"] == true);
            let text = action == "finder.copyPath";
            let paths = selected(data, cut, text)?;
            clipboard::write(&paths, text, cut)?;
            Ok(response(paths.len(), &paths, Vec::new(), false))
        }
        "finder.paste" | "finder.duplicate" => transfer(data, action == "finder.paste"),
        "finder.rename" => rename(data),
        "finder.trash" => trash(data),
        "finder.properties" => {
            let paths = selected(data, false, true)?;
            if paths.len() != 1 {
                return Err("请只选择一个项目以查看属性。".into());
            }
            let name = wide(&paths[0].to_string_lossy());
            if unsafe {
                SHObjectProperties(null_mut(), SHOP_FILEPATH as u32, name.as_ptr(), null())
            } == 0
            {
                return Err("无法显示 Windows 属性。".into());
            }
            Ok(response(1, &paths, Vec::new(), false))
        }
        _ => Err("不支持此文件操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_overwrite_and_no_recursive_copy() {
        let dir = std::env::temp_dir().join(format!(
            "nearlymac-finder-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&dir).unwrap();
        let a = dir.join("a.txt");
        let b = dir.join("b.txt");
        fs::write(&a, b"first").unwrap();
        fs::write(&b, b"second").unwrap();
        assert_eq!(
            available(&dir, "a.txt", false).unwrap(),
            dir.join("a (1).txt")
        );
        assert!(rename(&json!({"path":a,"name":"b.txt"})).is_err());
        assert_eq!(fs::read(&a).unwrap(), b"first");
        assert_eq!(fs::read(&b).unwrap(), b"second");
        assert!(copy_item(&dir, &dir, false).is_err());
        fs::remove_file(a).unwrap();
        fs::remove_file(b).unwrap();
        fs::remove_dir(dir).unwrap();
    }
    #[test]
    fn refuse_bad_commands_without_touching_user_data() {
        assert!(handle("finder.trash", &json!({})).is_err());
        assert!(handle("finder.rename", &json!({"paths":[]})).is_err());
        assert!(checked(r"C:\x\..\y").is_err());
    }
}
