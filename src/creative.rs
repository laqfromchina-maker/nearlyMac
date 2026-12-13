//! Bounded local imports. No caller-supplied paths or external programs.
use crate::finder;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

const MIB: usize = 1024 * 1024;
const IMAGE_LIMIT: usize = 24 * MIB;
const PDF_LIMIT: usize = 16 * MIB;

fn decode(value: &Value, limit: usize) -> Result<Vec<u8>, String> {
    let data = value["data"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("缺少文件内容")?;
    let too_large = || format!("文件超过 {} MiB 的上限。", limit / MIB);
    if data.len() > limit.div_ceil(3) * 4 {
        return Err(too_large());
    }
    let bytes = STANDARD.decode(data).map_err(|_| "文件编码无效")?;
    if bytes.len() > limit {
        return Err(too_large());
    }
    Ok(bytes)
}

fn image_name(value: &Value) -> Result<(&str, &str), String> {
    let name = value["name"].as_str().ok_or("缺少文件名")?;
    let (stem, ext) = name.rsplit_once('.').ok_or("缺少图片扩展名")?;
    if !finder::valid_name(name)
        || name.starts_with('.')
        || name.trim() != name
        || name.encode_utf16().count() > 249
        || name.contains(['\u{202e}', '\u{202d}', '\u{202a}', '\u{202b}'])
    {
        return Err("图片名称无效，请使用简短的文件名。".into());
    }
    Ok((stem, ext))
}

fn image_signature(ext: &str, data: &[u8]) -> bool {
    match ext.to_ascii_lowercase().as_str() {
        "png" => data.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR") && data.len() >= 33,
        "jpg" | "jpeg" | "jfif" => data.starts_with(&[255, 216, 255]) && data.len() >= 12,
        "gif" => data.len() >= 13 && (data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a")),
        "webp" => data.len() >= 20 && data.starts_with(b"RIFF") && &data[8..12] == b"WEBP",
        "bmp" => data.len() >= 26 && data.starts_with(b"BM"),
        "avif" if data.len() >= 16 && &data[4..8] == b"ftyp" => {
            let end = u32::from_be_bytes(data[..4].try_into().unwrap()) as usize;
            (16..=data.len().min(4096)).contains(&end)
                && data[8..end]
                    .chunks_exact(4)
                    .any(|brand| brand == b"avif" || brand == b"avis")
        }
        _ => false,
    }
}

fn import(dir: &Path, stem: &str, ext: &str, data: &[u8]) -> Result<Value, String> {
    for suffix in 1..=999 {
        let name = if suffix == 1 {
            format!("{stem}.{ext}")
        } else {
            format!("{stem} ({suffix}).{ext}")
        };
        let path = dir.join(&name);
        match fs::File::create_new(&path) {
            Ok(mut file) => {
                if let Err(e) = file.write_all(data).and_then(|_| file.flush()) {
                    drop(file);
                    let _ = fs::remove_file(&path);
                    return Err(format!("写入图片失败。{e}"));
                }
                return Ok(json!({"name":name,"path":path}));
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("无法导入图片。{e}")),
        }
    }
    Err("同名图片过多，请重命名后重试。".into())
}

pub fn handle(action: &str, value: &Value) -> Result<Value, String> {
    match action {
        "creative.image" => {
            let (stem, ext) = image_name(value)?;
            let data = decode(value, IMAGE_LIMIT)?;
            if !image_signature(ext, &data) {
                return Err("图片格式不受支持，或内容与扩展名不匹配。".into());
            }
            import(&finder::library_dir("pictures")?, stem, ext, &data)
        }
        "creative.pdf" => {
            let page = value["page"]
                .as_u64()
                .filter(|p| *p < 4096)
                .ok_or("PDF 页码无效")?;
            let data = decode(value, PDF_LIMIT)?;
            if !data.starts_with(b"%PDF-") {
                return Err("请选择有效的 PDF 文档。".into());
            }
            let (png, pages) = finder::preview::render_pdf(&data, page)
                .map_err(|_| "无法读取 PDF。请检查文件是否损坏或设置了密码。")?
                .ok_or("无法渲染该页。请检查页码和文档大小。")?;
            Ok(json!({"kind":"pdf","mime":"image/png","data":STANDARD.encode(png),"pages":pages}))
        }
        _ => Err("不支持此媒体操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_paths_and_invalid_images() {
        for name in [
            "..\\x.png",
            "c:/x.png",
            "x:stream.gif",
            "AUX.jpg",
            ".invisible.png",
            "test.\0png",
            "x\u{202e}.png",
        ] {
            assert!(image_name(&json!({"name":name})).is_err());
        }
        assert!(image_signature(
            "JpG",
            &[255, 216, 255, 1, 1, 1, 1, 1, 1, 1, 1, 1]
        ));
        assert!(!image_signature("exe", b"BM"));
        assert!(!image_signature("png", b"<svg/>"));
        assert!(!image_signature("avif", b"\xff\xff\xff\xffftypavif0000"));
        assert!(handle("creative.image", &json!({"name":"x.png","data":"QUJD"})).is_err());
    }
    #[test]
    fn reject_oversize_or_invalid_inputs_before_render() {
        assert_eq!(decode(&json!({"data":"AQI="}), 2).unwrap(), vec![1, 2]);
        assert!(decode(&json!({"data":"AQID"}), 2).is_err());
        assert!(decode(&json!({"data":"not base64"}), 16).is_err());
        assert!(handle("creative.pdf", &json!({"page":4096,"data":"AQID"})).is_err());
        assert!(handle("creative.pdf", &json!({"page":0,"data":"AQID"})).is_err());
    }
}
