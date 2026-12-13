//! Bounded Quick Look responses. No shell extensions, document scripts or
//! executable content are loaded by the embedded desktop.
use super::io_message;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{fs::File, io::Read, path::Path};
use windows::{
    Data::Pdf::{PdfDocument, PdfPageRenderOptions},
    Storage::Streams::{
        Buffer, DataReader, DataWriter, InMemoryRandomAccessStream, InputStreamOptions,
    },
};

const MIB: u64 = 1024 * 1024;
const TEXT_LIMIT: u64 = 256 * 1024;
const MEDIA_LIMIT: u64 = 12 * MIB;
const IMAGE_LIMIT: u64 = 8 * MIB;
const PDF_LIMIT: u64 = 16 * MIB;

fn format(ext: &str) -> Option<(&'static str, &'static str)> {
    Some(match ext {
        "pdf" => ("pdf", "image/png"),
        "png" => ("image", "image/png"),
        "jpg" | "jpeg" | "jfif" => ("image", "image/jpeg"),
        "webp" => ("image", "image/webp"),
        "gif" => ("image", "image/gif"),
        "bmp" => ("image", "image/bmp"),
        "avif" => ("image", "image/avif"),
        "ico" => ("image", "image/x-icon"),
        "mp3" => ("audio", "audio/mpeg"),
        "flac" => ("audio", "audio/flac"),
        "wav" => ("audio", "audio/wav"),
        "m4a" => ("audio", "audio/mp4"),
        "aac" => ("audio", "audio/aac"),
        "opus" | "ogg" => ("audio", "audio/ogg"),
        "mp4" | "m4v" => ("video", "video/mp4"),
        "webm" => ("video", "video/webm"),
        "mov" => ("video", "video/quicktime"),
        "txt" | "md" | "log" | "json" | "jsonl" | "toml" | "ini" | "conf" | "cfg" | "css"
        | "html" | "htm" | "svg" | "xml" | "yml" | "yaml" | "csv" | "tsv" | "rs" | "sql" | "js"
        | "mjs" | "cjs" | "jsx" | "ts" | "tsx" | "vue" | "py" | "java" | "kt" | "swift" | "rb"
        | "go" | "cpp" | "h" | "hpp" | "c" | "cs" | "php" | "sh" | "ps1" | "bat" | "cmd"
        | "lua" | "dart" | "tex" | "srt" | "vtt" => ("text", "text/plain"),
        _ => return None,
    })
}

fn decode_text(raw: &[u8]) -> Option<String> {
    if raw.starts_with(&[255, 254]) || raw.starts_with(&[254, 255]) {
        let units: Vec<_> = raw[2..]
            .chunks_exact(2)
            .map(|pair| {
                if raw[0] == 255 {
                    u16::from_le_bytes([pair[0], pair[1]])
                } else {
                    u16::from_be_bytes([pair[0], pair[1]])
                }
            })
            .collect();
        return Some(String::from_utf16_lossy(&units));
    }
    if raw.contains(&0) {
        return None;
    }
    Some(String::from_utf8_lossy(raw.strip_prefix(&[239, 187, 191]).unwrap_or(raw)).into_owned())
}

// The caller starts one background thread per IPC request. Initialize WinRT
// on that thread and perform asynchronous PDF work in a multithreaded apartment.
#[link(name = "runtimeobject")]
extern "system" {
    fn RoInitialize(kind: u32) -> i32;
    fn RoUninitialize();
}
struct Runtime;
impl Drop for Runtime {
    fn drop(&mut self) {
        unsafe {
            RoUninitialize();
        }
    }
}

pub(crate) fn render_pdf(
    bytes: &[u8],
    index: u64,
) -> windows::core::Result<Option<(Vec<u8>, u32)>> {
    unsafe {
        windows::core::HRESULT(RoInitialize(1)).ok()?;
    }
    let _runtime = Runtime;
    let input = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::new()?;
    writer.WriteBytes(bytes)?;
    if input.WriteAsync(&writer.DetachBuffer()?)?.join()? as usize != bytes.len() {
        return Ok(None);
    }
    input.Seek(0)?;
    let document = PdfDocument::LoadFromStreamAsync(&input)?.join()?;
    let count = document.PageCount()?;
    if index >= count as u64 || count > 4096 {
        return Ok(None);
    }
    let page = document.GetPage(index as u32)?;
    let size = page.Size()?;
    if !size.Width.is_finite()
        || !size.Height.is_finite()
        || size.Width <= 0.0
        || size.Height <= 0.0
    {
        return Ok(None);
    }
    let scale = 1440.0 / size.Width.max(size.Height);
    let options = PdfPageRenderOptions::new()?;
    options.SetDestinationWidth(((size.Width * scale).round() as u32).clamp(1, 1440))?;
    options.SetDestinationHeight(((size.Height * scale).round() as u32).clamp(1, 1440))?;
    let output = InMemoryRandomAccessStream::new()?;
    page.RenderWithOptionsToStreamAsync(&output, &options)?
        .join()?;
    page.Close()?;
    let size = output.Size()?;
    if size == 0 || size > IMAGE_LIMIT {
        return Ok(None);
    }
    output.Seek(0)?;
    let buffer = output
        .ReadAsync(
            &Buffer::Create(size as u32)?,
            size as u32,
            InputStreamOptions::None,
        )?
        .join()?;
    let reader = DataReader::FromBuffer(&buffer)?;
    let mut image = vec![0; size as usize];
    reader.ReadBytes(&mut image)?;
    Ok(Some((image, count)))
}

pub(super) fn load(path: &Path, page: u64) -> Result<Value, String> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let Some((kind, mime)) = format(&ext) else {
        return Ok(json!({"kind":"info"}));
    };
    let limit = match kind {
        "text" => TEXT_LIMIT,
        "pdf" => PDF_LIMIT,
        "image" => IMAGE_LIMIT,
        _ => MEDIA_LIMIT,
    };
    let file = File::open(path).map_err(io_message)?;
    let metadata = file.metadata().map_err(io_message)?;
    if !metadata.is_file() {
        return Ok(json!({"kind":"info"}));
    }
    let too_large = || format!("文件超过 {} MiB 的预览上限。", limit / MIB);
    if kind != "text" && metadata.len() > limit {
        return Err(too_large());
    }
    let mut bytes = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(io_message)?;
    let truncated = bytes.len() as u64 > limit;
    if kind == "text" {
        bytes.truncate(limit as usize);
        let text = decode_text(&bytes).ok_or("无法按纯文本显示此文件。")?;
        return Ok(json!({"kind":"text","text":text,"truncated":truncated}));
    }
    if truncated {
        return Err(too_large());
    }
    let mut pages = 1;
    if kind == "pdf" {
        if !bytes.starts_with(b"%PDF-") {
            return Err("无效的 PDF 文件。".into());
        }
        (bytes, pages) = render_pdf(&bytes, page)
            .ok()
            .flatten()
            .ok_or("无法预览此 PDF，它可能已加密、损坏或超过预览限制。")?;
    }
    Ok(json!({"kind":kind,"mime":mime,"data":STANDARD.encode(bytes),"pages":pages}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scriptable_formats_are_inert() {
        for ext in ["html", "htm", "svg", "xml", "js", "ts", "ps1"] {
            assert_eq!(format(ext), Some(("text", "text/plain")));
        }
        assert!(format("exe").is_none());
    }
    #[test]
    fn parses_boms_and_avoids_binary_text() {
        assert_eq!(decode_text(&[255, 254, 45, 78]).as_deref(), Some("中"));
        assert_eq!(decode_text(b"\xef\xbb\xbfhello").as_deref(), Some("hello"));
        assert!(decode_text(&[0, 1, 2]).is_none());
    }
}
