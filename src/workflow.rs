//! Write converted text only into nearlyMacfile/Documents. Validate every
//! name and payload before creating the first file. Never replace a file.
use crate::finder;
use serde_json::{json, Value};
use std::{
    fs::File,
    io::{self, Write},
    path::Path,
};

const MAX_FILES: usize = 32;
const MAX_FILE: usize = 2 * 1024 * 1024;
const MAX_TOTAL: usize = 8 * 1024 * 1024;

struct Copy<'a> {
    stem: &'a str,
    ext: &'a str,
    text: &'a str,
}

fn validated(value: &Value) -> Result<Vec<Copy<'_>>, String> {
    let files = value["files"]
        .as_array()
        .filter(|files| (1..=MAX_FILES).contains(&files.len()))
        .ok_or("每次请选择 1 至 32 个文件")?;
    let mut size = 0;
    let mut result = Vec::with_capacity(files.len());
    for (index, item) in files.iter().enumerate() {
        let name = item["name"].as_str().ok_or("缺少文件名")?;
        if !finder::valid_name(name)
            || name.starts_with('.')
            || name.trim() != name
            || name.encode_utf16().count() > 160
            || name.contains(['\u{202e}', '\u{202d}', '\u{202a}', '\u{202b}', '\u{202c}'])
            || name.chars().any(|c| ('\u{2066}'..='\u{2069}').contains(&c))
        {
            return Err(format!(
                "第 {} 个文件名称无效，请使用简短的文件名",
                index + 1
            ));
        }
        let (stem, ext) = name.rsplit_once('.').ok_or("文件名缺少扩展名")?;
        if !matches!(
            ext.to_ascii_lowercase().as_str(),
            "txt" | "md" | "log" | "csv" | "tsv" | "json"
        ) {
            return Err("只支持 TXT、MD、LOG、CSV、TSV、JSON 纯文本文件".into());
        }
        let text = item["text"]
            .as_str()
            .filter(|v| !v.contains('\0'))
            .ok_or("只能导出纯文本")?;
        size += text.len();
        if text.len() > MAX_FILE || size > MAX_TOTAL {
            return Err("每个副本限 2 MiB，全部副本合计限 8 MiB".into());
        }
        result.push(Copy { stem, ext, text });
    }
    Ok(result)
}

fn create(folder: &Path, item: Copy<'_>) -> io::Result<String> {
    for n in 1..=999 {
        let Copy { stem, ext, text } = item;
        let name = if n == 1 {
            format!("{stem}.{ext}")
        } else {
            format!("{stem} ({n}).{ext}")
        };
        let path = folder.join(&name);
        let mut file = match File::create_new(&path) {
            Ok(f) => f,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        };
        if let Err(e) = file.write_all(text.as_bytes()).and_then(|_| file.flush()) {
            drop(file);
            let _ = std::fs::remove_file(path);
            return Err(e);
        }
        return Ok(name);
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "同名文件过多"))
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    if action != "workflow.copies" {
        return Err("不支持此自动操作".into());
    }
    let items = validated(data)?;
    let dir = finder::library_dir("documents")?;
    let mut names = Vec::new();
    let mut errors = Vec::new();
    for (i, item) in items.into_iter().enumerate() {
        match create(&dir, item) {
            Ok(name) => names.push(name),
            Err(e) => errors.push(format!("第 {} 项写入失败，{e}", i + 1)),
        }
    }
    Ok(json!({"names":names,"errors":errors}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_text_with_safe_local_names() {
        for name in [
            "..\\files.txt",
            "C:/users/abc.md",
            ".hidden.txt",
            " report.log",
            "file.txt:ads.txt",
            "NUL.json",
            "a\u{202e}exe.txt",
            "bat.cmd",
            "file.url",
            "desktop.ini",
            "file.html",
        ] {
            assert!(validated(&json!({"files":[{"name":name,"text":"x"}]})).is_err());
        }
        let sample = json!({"files":[{"name":"报告 副本.TXT","text":"正文"}]});
        assert_eq!(validated(&sample).unwrap()[0].text, "正文");
        assert!(validated(&json!({"files":[{"name":"abc.txt","text":"\0"}]})).is_err());
        assert!(validated(&json!({"files":[{"name":"测".repeat(160)+".txt","text":""}]})).is_err());
    }

    #[test]
    fn bounded_before_any_io() {
        let file = json!({"name":"abc.txt","text":""});
        assert!(validated(&json!({"files":[]})).is_err());
        assert!(validated(&json!({"files":vec![file;33]})).is_err());
        let sample = json!({"name":"abc.txt","text":"x".repeat(MAX_FILE)});
        assert!(validated(&json!({"files":vec![sample;5]})).is_err());
        assert!(
            validated(&json!({"files":[{"name":"abc.txt","text":"x".repeat(MAX_FILE+1)}]}))
                .is_err()
        );
        assert!(handle("workflow.other", &Value::Null).is_err());
    }
}
