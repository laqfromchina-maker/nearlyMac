//! Treat the archive strictly as a byte stream. Recreate only ordinary
//! files/directories from a bounded, validated HFS catalog. Resolve framework
//! aliases in memory, then reproduce them with package-internal file links.
use super::*;
use std::collections::{BTreeMap, HashSet};
const LIMIT: u64 = 3 * 1024 * 1024 * 1024;
const MAX_FILES: usize = 40_000;

#[derive(Debug)]
struct Item {
    path: PathBuf,
    size: u64,
    link: bool,
    folder: bool,
}
fn safe_component(s: &str) -> bool {
    if s.is_empty()
        || s.len() > 255
        || s.ends_with([' ', '.'])
        || s.chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
    {
        return false;
    }
    let stem = s
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    if matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$"
    ) {
        return false;
    }
    !["LPT", "COM"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|s| {
            s.chars().count() == 1 && s.chars().any(|c| c.is_ascii_digit() || "¹²³".contains(c))
        })
    })
}

fn plan(list: &str) -> Result<(String, Vec<Item>, u64), String> {
    let mut plists = list
        .lines()
        .filter_map(|s| s.strip_prefix("Path = "))
        .filter(|n| root_plist(n));
    let root = plists
        .next()
        .and_then(|n| n.strip_suffix(r"\Contents\Info.plist"))
        .ok_or("未找到可试运行的应用")?;
    if plists.next().is_some() || !root.split('\\').all(safe_component) {
        return Err("应用包根目录有歧义".into());
    }
    let prefix = format!("{root}\\");
    let mut files = vec![];
    let mut total = 0u64;
    let mut names = HashSet::new();
    for block in list.split("\n\n") {
        let mut lines = block.lines();
        let Some(rel) = lines
            .next()
            .and_then(|s| s.strip_prefix("Path = "))
            .and_then(|s| s.strip_prefix(&prefix))
        else {
            continue;
        };
        if files.len() >= MAX_FILES
            || rel.len() > 1024
            || rel.split('\\').count() > 48
            || !rel.split('\\').all(safe_component)
            || !names.insert(rel.to_lowercase())
        {
            return Err("不支持重名、越界、设备名称或过深的应用目录".into());
        }
        let mut data = BTreeMap::new();
        for row in lines {
            let Some((key, value)) = row.split_once(" = ") else {
                return Err("镜像项目格式无效".into());
            };
            if data.insert(key, value).is_some() {
                return Err("镜像项目字段重复".into());
            }
        }
        if data.contains_key("Path")
            || data.contains_key("Hard Link")
            || data.contains_key("Symbolic Link")
            || data.get("Alternate Stream") == Some(&"+")
        {
            return Err("应用包包含无法验证的重定向或附加流".into());
        }
        let folder = match data.get("Folder") {
            Some(&"+") => true,
            Some(&"-") => false,
            _ => return Err("无法确定镜像文件类型".into()),
        };
        let link = match data.get("Mode").and_then(|m| m.chars().next()) {
            Some('d') if folder => false,
            Some('-') if !folder => false,
            Some('l') if !folder => true,
            _ => return Err("试运行当前仅支持含标准文件权限的 HFS 应用包".into()),
        };
        let size = if folder {
            0
        } else {
            data.get("Size")
                .and_then(|s| s.parse::<u64>().ok())
                .ok_or("缺少文件长度")?
        };
        total = total.checked_add(size).ok_or("镜像长度溢出")?;
        if total > LIMIT || link && !(1..=1024).contains(&size) {
            return Err("试运行限制为 3 GB，链接长度不能超过 1024 字节".into());
        }
        files.push(Item {
            path: PathBuf::from(rel),
            size,
            link,
            folder,
        });
    }
    if total == 0 {
        return Err("应用包不含文件".into());
    }
    Ok((root.to_string(), files, total))
}

// Accept a relative macOS link only when every path component stays in .app.
// Neither 7-Zip nor the Windows symlink parser interprets these link targets.
fn relative_target(path: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    let s = std::str::from_utf8(bytes).map_err(|_| "应用内部链接编码错误")?;
    let mut dest = path.parent().ok_or("无效的链接")?.to_owned();
    for part in s.split('/') {
        match part {
            "." => (),
            ".." => {
                if !dest.pop() {
                    return Err("应用内部链接超出包范围".into());
                }
            }
            name if safe_component(name) => dest.push(name),
            _ => return Err("不支持绝对路径或设备链接".into()),
        }
    }
    if dest.as_os_str().is_empty() {
        return Err("无法创建指向根目录的链接".into());
    }
    Ok(dest)
}

type Links = BTreeMap<PathBuf, PathBuf>;
fn resolve(name: &Path, links: &Links) -> Result<PathBuf, String> {
    let mut p = name.to_path_buf();
    for _ in 0..24 {
        let mut replacement = None;
        for head in p.ancestors() {
            if let Some(target) = links.get(head) {
                let tail = p.strip_prefix(head).map_err(|_| "无效的内部别名")?;
                let q = if tail.as_os_str().is_empty() {
                    target.clone()
                } else {
                    target.join(tail)
                };
                if q.as_os_str().len() > 1500 {
                    return Err("应用内部链接过深".into());
                }
                replacement = Some(q);
                break;
            }
        }
        if let Some(q) = replacement {
            p = q;
        } else {
            return Ok(p);
        }
    }
    Err("应用内部链接形成循环或嵌套过深".into())
}

struct Materialize<'a> {
    root: &'a Path,
    links: &'a Links,
    children: BTreeMap<PathBuf, Vec<PathBuf>>,
    budget: usize,
}
impl Materialize<'_> {
    fn expand(&mut self, source: &Path, out: &Path, depth: u8) -> Result<(), String> {
        if self.budget == 0 || depth > 48 || out.as_os_str().len() > 1800 || cancelled() {
            return Err("已取消或超过试运行目录限制".into());
        }
        self.budget -= 1;
        let target = resolve(source, self.links)?;
        let dest = self.root.join(out);
        if let Some(children) = self.children.get(&target) {
            fs::create_dir(&dest).map_err(|e| format!("无法创建内部目录 · {e}"))?;
            for child in children.clone() {
                let name = child.file_name().ok_or("无效的子目录")?;
                self.expand(&child, &out.join(name), depth + 1)?;
            }
        } else {
            let original = self.root.join(target);
            if !regular(&original) {
                return Err(format!("应用内部链接目标不存在 · {}", source.display()));
            }
            fs::hard_link(original, dest).map_err(|e| format!("无法创建包内文件别名 · {e}"))?;
        }
        Ok(())
    }
}
fn consume(mut data: impl Read, root: &Path, files: Vec<Item>, total: u64) -> Result<(), String> {
    let mut links = Links::new();
    let mut children = BTreeMap::<PathBuf, Vec<PathBuf>>::new();
    let mut done = 0u64;
    let mut buffer = vec![0u8; 256 * 1024];
    let mut progress = 0;
    for item in files {
        if cancelled() {
            return Err("试运行已取消".into());
        }
        let n = &item.path;
        let dest = root.join(n);
        children
            .entry(n.parent().ok_or("缺少父目录")?.to_owned())
            .or_default()
            .push(n.clone());
        if item.folder {
            children.entry(n.clone()).or_default();
            fs::create_dir_all(dest).map_err(|e| e.to_string())?;
            continue;
        }
        let mut file = None;
        if !item.link {
            fs::create_dir_all(dest.parent().ok_or("无效的应用文件")?)
                .map_err(|e| e.to_string())?;
            file = Some(File::create_new(&dest).map_err(|e| format!("无法新建试运行文件 · {e}"))?);
        }
        let mut remaining = item.size;
        while remaining > 0 {
            if cancelled() {
                return Err("试运行已取消".into());
            }
            let part = remaining.min(buffer.len() as u64) as usize;
            data.read_exact(&mut buffer[..part])
                .map_err(|_| "镜像数据不完整")?;
            if let Some(out) = file.as_mut() {
                out.write_all(&buffer[..part])
                    .map_err(|e| format!("写入试运行目录失败 · {e}"))?;
            } else {
                links.insert(n.clone(), relative_target(n, &buffer[..part])?);
            }
            remaining -= part as u64;
            done += part as u64;
            if done * 100 / total > progress {
                progress = done * 100 / total;
                phase(&format!("正在展开临时应用包 · {progress}%"));
            }
        }
    }
    if data.read(&mut buffer[..1]).map_err(|_| "读取镜像失败")? != 0 || done != total {
        return Err("镜像流和目录大小不一致".into());
    }
    phase("正在验证框架和内部文件别名…");
    let mut tree = Materialize {
        root,
        links: &links,
        children,
        budget: MAX_FILES,
    };
    for k in links.keys() {
        tree.expand(k, k, 0)?;
    }
    Ok(())
}

pub(super) fn unpack(image: &Path, base: &Path, meta: &Value) -> Result<PathBuf, String> {
    let list = String::from_utf8(seven(image, None, 24 * MB)?)
        .map_err(|_| "无法读取镜像目录")?
        .replace("\r\n", "\n");
    let (prefix, files, total) = plan(&list)?;
    let app = base.join(prefix.rsplit('\\').next().ok_or("找不到应用名称")?);
    fs::create_dir(&app).map_err(|e| e.to_string())?;
    // -sns- stops HFS xattrs from being appended after the last file.
    // Always consume the stream in the exact order returned by 7z l -slt.
    let mut child = Command::new(archiver()?)
        .args(["x", "-so", "-spd", "-sns-", "-bd", "-y", "--"])
        .arg(image)
        .arg(prefix)
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| format!("无法打开镜像 · {e}"))?;
    let pipe = child.stdout.take().ok_or("读取镜像失败")?;
    let begin = Instant::now();
    phase("正在展开临时应用包…");
    let result = thread::scope(|scope| {
        let (send, recv) = mpsc::sync_channel(1);
        let dir = &app;
        scope.spawn(move || {
            let _ = send.send(consume(io::BufReader::new(pipe), dir, files, total));
        });
        loop {
            let failure = if cancelled() {
                Some("试运行已取消")
            } else if begin.elapsed() > Duration::from_secs(240) {
                Some("展开应用包超时")
            } else {
                None
            };
            if let Some(reason) = failure {
                let _ = child.kill();
                let _ = child.wait();
                break Err(reason.to_owned());
            }
            let status = child.try_wait();
            match status {
                Ok(Some(success)) => {
                    let result = recv.recv().map_err(|_| "无法读取应用包内容".to_string())?;
                    result?;
                    if !success.success() {
                        break Err("镜像读取失败".into());
                    }
                    break Ok(());
                }
                Ok(None) => match recv.recv_timeout(Duration::from_millis(80)) {
                    Ok(Err(e)) => {
                        let _ = child.kill();
                        let _ = child.wait();
                        break Err(e);
                    }
                    Ok(Ok(())) => {
                        break if child.wait().is_ok_and(|s| s.success()) {
                            Ok(())
                        } else {
                            Err("应用包验证失败".into())
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => {
                        let _ = child.kill();
                        let _ = child.wait();
                        break Err("展开应用时发生错误".into());
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => (),
                },
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    break Err(e.to_string());
                }
            }
        }
    });
    result?;
    // Verify the exact entry point again after streaming, including Info.plist.
    let info = app.join(r"Contents\Info.plist");
    if !regular(&info) || fs::metadata(&info).map_err(|e| e.to_string())?.len() > MB as u64 {
        return Err("缺少有效的应用信息".into());
    }
    let plist = plist::Value::from_file(info).map_err(|_| "应用信息校验失败")?;
    let exe = plist
        .as_dictionary()
        .and_then(|d| d.get("CFBundleExecutable"))
        .and_then(plist::Value::as_string)
        .filter(|s| safe_component(s) && leaf(s) && meta["executable"] == **s)
        .ok_or("应用入口与检查记录不符")?;
    let binary = app.join(r"Contents\MacOS").join(exe);
    if !regular(&binary)
        || fs::metadata(&binary).map_err(|e| e.to_string())?.len() > 128 * MB as u64
    {
        return Err("主程序大小或格式不符合要求".into());
    }
    let (targets, _) = macho(&fs::read(&binary).map_err(|e| e.to_string())?)
        .ok_or("应用入口不是有效的 Mach-O 文件")?;
    if !targets
        .iter()
        .any(|t| t["arch"] == "x86_64" || t["arch"] == "arm64")
    {
        return Err("仅支持 x86_64 或 arm64 的应用入口".into());
    }
    Ok(app)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_traversal_and_devices() {
        for n in [
            "COM1.txt",
            "LPT²",
            "NUL",
            "..",
            "a.",
            "... ",
            "<dir>",
            "x:y",
            r"\\remote",
            r"C:\a",
            "x\npath",
            "CONIN$",
        ] {
            assert!(!safe_component(n), "{n}");
        }
        assert!(safe_component("@scope"));
        let p = Path::new(r"Contents\Frameworks\A");
        for bad in [
            "/etc/passwd",
            "../../../a",
            "//server/file",
            "C:evil",
            "a/../NUL",
            r"..\evil",
        ] {
            assert!(relative_target(p, bad.as_bytes()).is_err());
        }
        assert_eq!(
            relative_target(p, b"../MacOS/QQ").unwrap(),
            Path::new(r"Contents\MacOS\QQ")
        );
    }
    #[test]
    fn no_recursive_links() {
        let mut links = Links::from([("A".into(), "B".into()), ("B".into(), "A".into())]);
        assert!(resolve(Path::new("A"), &links).is_err());
        links.insert("B".into(), "C".into());
        assert_eq!(
            resolve(Path::new(r"A\App"), &links).unwrap(),
            Path::new(r"C\App")
        );
    }
    #[test]
    fn reject_ambiguous_names() {
        let item="Path = Docs\\Test.app\\Contents\\Info.plist\nFolder = -\nSize = 1\nMode = -rw-r--r--\nAlternate Stream = -\n\n";
        assert!(plan(item).is_ok());
        for hidden in [r"..\bad", "NUL.txt", "file:attr", "info.PLIST", "x."] {
            let dup = format!("{}{}", item, item.replace("Info.plist", hidden));
            assert!(plan(&dup).is_err());
        }
        assert!(plan(&item.replace("= 1", "= 4000000000")).is_err());
        assert!(plan(&item.replace("Stream = -", "Stream = +")).is_err());
    }
}
