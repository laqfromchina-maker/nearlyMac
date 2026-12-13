//! App shortcuts in nearlyMac's private desktop. Only write shell links here.
//! Never ask the Windows shell to load or resolve a link supplied by a user.
use crate::{finder, system::Apartment};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::{self, Read, Write},
    os::windows::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
    },
    path::{Path, PathBuf},
};
use windows::{
    core::{Interface, HSTRING},
    Win32::{
        System::Com::{CoCreateGuid, CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER},
        UI::Shell::{IShellLinkW, ShellLink},
    },
};
use windows_sys::Win32::Storage::FileSystem::{
    MoveFileW, FILE_ATTRIBUTE_OFFLINE, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_OPEN_REPARSE_POINT,
};

pub fn valid_id(id: &str) -> bool {
    const APPS: &[&str] = &[
        "finder",
        "activity",
        "preview",
        "quicktime",
        "voicememos",
        "photobooth",
        "imagecapture",
        "movie",
        "band",
        "board",
        "journal",
        "pages",
        "numbers",
        "keynote",
        "playground",
        "sysinfo",
        "console",
        "printers",
        "midisetup",
        "colorsync",
        "btshare",
        "screenshot",
        "magnifier",
        "colorpicker",
        "voiceover",
        "fontbook",
        "migration",
        "directory",
        "airport",
        "shortcuts",
        "automator",
        "scripteditor",
        "tips",
        "passwords",
        "chess",
        "games",
        "grapher",
        "books",
        "dictionary",
        "screenshare",
        "mirroring",
        "phone",
        "facetime",
        "findmy",
        "home",
        "bootcamp",
        "news",
        "podcasts",
        "stocks",
        "tv",
        "dvd",
        "diskutility",
        "spaces",
        "launchpad",
        "safari",
        "messages",
        "mail",
        "maps",
        "photos",
        "calendar",
        "notes",
        "music",
        "store",
        "settings",
        "weather",
        "reminders",
        "stickies",
        "text",
        "contacts",
        "terminal",
        "macapps",
        "calculator",
        "clock",
        "camera",
        "paint",
        "explorer",
        "download",
        "trash",
    ];
    APPS.contains(&id)
        || id.strip_prefix("app-").is_some_and(|s| {
            s.len() == 16 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        })
}

fn shortcut_name(raw: &str) -> Result<&str, String> {
    let name = if raw.to_ascii_lowercase().ends_with(".lnk") {
        &raw[..raw.len() - 4]
    } else {
        raw
    };
    if !finder::valid_name(name)
        || name != name.trim()
        || name.starts_with('.')
        || name.encode_utf16().count() > 245
        || name.contains(['\u{202a}', '\u{202b}', '\u{202d}', '\u{202e}'])
    {
        return Err("快捷方式名称无效，请使用简短的应用名称。".into());
    }
    Ok(name)
}

fn target(exe: PathBuf, preview: bool) -> PathBuf {
    if preview {
        if let Some(project) = exe
            .ancestors()
            .skip(1)
            .take(3)
            .find(|dir| {
                dir.file_name()
                    .is_some_and(|n| n.eq_ignore_ascii_case("target"))
            })
            .and_then(Path::parent)
        {
            return project.join("nearlyMac.exe");
        }
        return exe.with_file_name("nearlyMac.exe");
    }
    exe
}

fn save_link(path: &Path, exe: &Path, id: &str, name: &str) -> windows::core::Result<()> {
    let _apartment = Apartment::new();
    let target = HSTRING::from(exe.as_os_str());
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        link.SetPath(&target)?;
        if let Some(dir) = exe.parent() {
            link.SetWorkingDirectory(&HSTRING::from(dir.as_os_str()))?;
        }
        link.SetArguments(&HSTRING::from(format!("--open-app {id}")))?;
        link.SetDescription(&HSTRING::from(format!("nearlyMac · {name}")))?;
        link.SetIconLocation(&target, 0)?;
        let file: IPersistFile = link.cast()?;
        file.Save(&HSTRING::from(path.as_os_str()), true)
    }
}

// Use the exact bytes as the icon cache key. Renaming a shortcut preserves its
// icon, while a different file replacing it does not inherit the association.
fn read_small(path: &Path, limit: u64) -> io::Result<Vec<u8>> {
    let file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file()
        || meta.file_attributes() & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_OFFLINE) != 0
        || meta.len() == 0
        || meta.len() > limit
    {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != meta.len() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(bytes)
}

fn record_path(cache: &Path, link: &Path) -> io::Result<PathBuf> {
    let digest = Sha256::digest(read_small(link, 64 * 1024)?);
    Ok(cache.join(format!("{digest:x}")))
}

fn remember(cache: &Path, link: &Path, id: &str) -> io::Result<()> {
    let path = record_path(cache, link)?;
    fs::create_dir_all(cache)?;
    match fs::File::create_new(&path) {
        Ok(mut file) => file.write_all(id.as_bytes()),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
            if read_small(&path, 32)? == id.as_bytes() {
                Ok(())
            } else {
                Err(e)
            }
        }
        Err(e) => Err(e),
    }
}

fn links(desktop: &Path, cache: &Path) -> io::Result<Value> {
    let mut map = json!({});
    if !cache.is_dir() {
        return Ok(map);
    }
    for entry in fs::read_dir(desktop)?.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if !name.to_ascii_lowercase().ends_with(".lnk") {
            continue;
        }
        let Ok(record) = record_path(cache, &entry.path()) else {
            continue;
        };
        let Ok(bytes) = read_small(&record, 32) else {
            continue;
        };
        if let Ok(id) = std::str::from_utf8(&bytes) {
            if valid_id(id) {
                map[name] = json!(id);
            }
        }
    }
    Ok(map)
}

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}

// IPersistFile::Save can replace existing files. Save only in a freshly
// allocated directory, then publish with the non-replacing MoveFileW.
fn create(desktop: &Path, cache: &Path, exe: &Path, id: &str, name: &str) -> io::Result<Value> {
    let guid = unsafe { CoCreateGuid() }.map_err(io::Error::other)?;
    let staging = desktop.join(format!(".{guid:?}"));
    fs::create_dir(&staging)?;
    let link = staging.join("app.lnk");
    let result = (|| {
        save_link(&link, exe, id, name).map_err(io::Error::other)?;
        remember(cache, &link, id)?;
        let from = wide(&link);
        for n in 1..=999 {
            let filename = if n == 1 {
                format!("{name}.lnk")
            } else {
                format!("{name} ({n}).lnk")
            };
            let dest = desktop.join(&filename);
            if unsafe { MoveFileW(from.as_ptr(), wide(&dest).as_ptr()) } != 0 {
                return Ok(json!({"name":filename, "path":dest, "id":id}));
            }
            let err = io::Error::last_os_error();
            if err.kind() != io::ErrorKind::AlreadyExists {
                return Err(err);
            }
        }
        Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "同名快捷方式过多",
        ))
    })();
    if result.is_err() {
        let _ = fs::remove_file(link);
    }
    let _ = fs::remove_dir(staging);
    result
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    let cache = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or("无法定位应用数据目录")?)
        .join(r"LumaDesktop\ShortcutIcons");
    match action {
        "desktop.links" => links(&finder::library_dir("desktop")?, &cache)
            .map_err(|e| format!("读取快捷方式失败。{e}")),
        "desktop.shortcut" => {
            let id = data["id"]
                .as_str()
                .filter(|s| valid_id(s))
                .ok_or("无效的应用 ID")?;
            let name = shortcut_name(data["name"].as_str().unwrap_or_default())?;
            let preview = env::args_os().any(|arg| arg == "--preview" || arg == "--windowed");
            let exe = target(env::current_exe().map_err(|e| e.to_string())?, preview);
            if !exe.is_absolute() || !exe.is_file() {
                return Err("找不到 nearlyMac.exe，无法创建快捷方式。".into());
            }
            create(&finder::library_dir("desktop")?, &cache, &exe, id, name)
                .map_err(|e| format!("创建桌面快捷方式失败。{e}"))
        }
        _ => Err("不支持的快捷方式操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allow_only_known_routes_and_safe_filenames() {
        for id in ["safari", "macapps", "app-0123456789abcdef"] {
            assert!(valid_id(id));
        }
        for id in [
            "task:42",
            "notepad.exe",
            "app-123",
            "app-0123456789abcdef0",
            "app-0123456789abcdeg",
            "app-0123456789abcdef --preview",
            "safari\n",
        ] {
            assert!(!valid_id(id));
        }
        assert_eq!(shortcut_name("备忘录.LNK").unwrap(), "备忘录");
        for name in [
            "",
            ".lnk",
            "NUL",
            "AUX.txt",
            r"..\test",
            "file:stream",
            "file.",
            "file ",
            "c:/test",
            "a\u{202e}exe",
            "bad\0name",
        ] {
            assert!(shortcut_name(name).is_err(), "{name:?}");
        }
    }

    #[test]
    fn preview_link_always_launches_the_release() {
        let project = Path::new(r"C:\测试\nearlyMac");
        for binary in [
            r"target\preview.exe",
            r"target\x86_64-pc-windows-msvc\release\nearly-mac.exe",
            "nearlyMac.exe",
        ] {
            assert_eq!(
                target(project.join(binary), true),
                project.join("nearlyMac.exe")
            );
        }
        let exe = project.join("renamed.exe");
        assert_eq!(target(exe.clone(), false), exe);
    }

    #[test]
    fn shortcuts_preserve_existing_files_and_ignore_replacements() {
        let guid = unsafe { CoCreateGuid() }.unwrap();
        let temp = env::temp_dir().join(format!("nearlyMac-links-test-{guid:?}"));
        fs::create_dir(&temp).unwrap();
        let cache = temp.join("cache");
        let existing = temp.join("备忘录.lnk");
        fs::write(&existing, b"unrelated file").unwrap();
        let result = create(
            &temp,
            &cache,
            &env::current_exe().unwrap(),
            "notes",
            "备忘录",
        )
        .unwrap();
        assert_eq!(result["name"], "备忘录 (2).lnk");
        assert_eq!(fs::read(existing).unwrap(), b"unrelated file");
        let path = PathBuf::from(result["path"].as_str().unwrap());
        let bytes = fs::read(&path).unwrap();
        assert_eq!(&bytes[..4], &[76, 0, 0, 0]);
        let args: Vec<_> = "--open-app notes"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        assert!(bytes.windows(args.len()).any(|w| w == args));
        assert_eq!(
            links(&temp, &cache).unwrap(),
            json!({"备忘录 (2).lnk":"notes"})
        );
        let renamed = temp.join("新名字.lnk");
        fs::rename(path, &renamed).unwrap();
        assert_eq!(links(&temp, &cache).unwrap(), json!({"新名字.lnk":"notes"}));
        fs::write(renamed, b"other content").unwrap();
        assert_eq!(links(&temp, &cache).unwrap(), json!({}));
        fs::remove_dir_all(&temp).unwrap();
    }
}
