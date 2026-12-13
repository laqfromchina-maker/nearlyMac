//! The local mailbox accepts user-selected EML bytes only. No account access,
//! SMTP, attachment extraction, remote resources, or caller-supplied URLs.
use base64::prelude::*;
use mailparse::{DispositionType, MailAddr, MailHeaderMap};
use serde_json::{json, Value};
use windows_sys::Win32::UI::{Shell::*, WindowsAndMessaging::*};

const MAX_FILE: usize = 8 * 1024 * 1024;
const MAX_TEXT: usize = 600_000;

fn header(text: &str) -> String {
    text.chars().filter(|x| !x.is_control()).take(768).collect()
}

// A text-only fallback for HTML-only messages. No source markup ever reaches
// a renderer. Ignore script/style content and all attributes, including URLs.
fn html_text(input: &str) -> String {
    let mut output = String::new();
    let mut source = input;
    let mut skip = "";
    while let Some((text, tag)) = source.split_once('<') {
        if skip.is_empty() {
            output.push_str(text);
        }
        let Some((inside, rest)) = tag.split_once('>') else {
            return output;
        };
        let kind = inside
            .trim_start()
            .split_ascii_whitespace()
            .next()
            .unwrap_or_default()
            .trim_end_matches('/')
            .to_ascii_lowercase();
        if skip.is_empty() {
            match kind.as_str() {
                "script" => skip = "/script",
                "style" => skip = "/style",
                "head" => skip = "/head",
                "br" | "/p" | "/li" | "/div" | "/tr" | "/h1" | "/h2" => output.push('\n'),
                "/td" => output.push(' '),
                _ => {}
            }
        } else if kind == skip {
            skip = "";
        }
        source = rest;
    }
    if skip.is_empty() {
        output.push_str(source);
    }
    output
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&#39;", "'")
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
}

fn parse(data: &Value) -> Result<Value, String> {
    let encoded = data["base64"].as_str().ok_or("请选择 EML 文件")?;
    if encoded.len() > MAX_FILE.div_ceil(3) * 4 {
        return Err("邮件文件不能超过 8 MB".into());
    }
    let bytes = BASE64_STANDARD
        .decode(encoded)
        .map_err(|_| "文件数据不完整")?;
    // Bound recursive multipart processing before invoking the MIME parser.
    if bytes.len() > MAX_FILE
        || bytes
            .split(|&b| b == b'\n')
            .filter(|s| {
                s.get(..12)
                    .is_some_and(|v| v.eq_ignore_ascii_case(b"content-type"))
            })
            .take(65)
            .count()
            > 64
    {
        return Err("邮件过大或包含过多 MIME 分段".into());
    }
    let mail = mailparse::parse_mail(&bytes).map_err(|_| "无法读取这封 EML 邮件")?;
    let field = |key| header(&mail.headers.get_first_value(key).unwrap_or_default());
    let from = field("From");
    let to = field("To");
    let subject = field("Subject");
    if from.is_empty() && to.is_empty() && subject.is_empty() && field("Date").is_empty() {
        return Err("文件缺少邮件头，请选择有效的 EML 邮件".into());
    }
    let sender = mailparse::addrparse(&from)
        .ok()
        .and_then(|list| match list.first()? {
            MailAddr::Single(addr) => Some(addr.addr.clone()),
            _ => None,
        });
    let date = mailparse::dateparse(&field("Date"))
        .ok()
        .and_then(|v| v.checked_mul(1000))
        .filter(|ms| (-8_640_000_000_000_000..=8_640_000_000_000_000).contains(ms));
    let mut plain = None;
    let mut html = None;
    let mut attachments = 0;
    for part in mail.parts() {
        let disposition = part.get_content_disposition();
        if disposition.disposition == DispositionType::Attachment
            || disposition.params.contains_key("filename")
            || part.ctype.params.contains_key("name")
        {
            attachments += 1;
            continue;
        }
        match part.ctype.mimetype.as_str() {
            "text/plain" if plain.is_none() => plain = Some(part),
            "text/html" if html.is_none() => html = Some(part),
            _ => {}
        }
    }
    let body = match plain.or(html) {
        Some(part) => {
            let source = part.get_body().map_err(|_| "邮件正文编码损坏")?;
            if plain.is_some() {
                source
            } else {
                html_text(&source)
            }
        }
        None => String::new(),
    }
    .replace("\r\n", "\n")
    .replace('\r', "\n")
    .replace('\0', "");
    if body.len() > MAX_TEXT {
        return Err("正文超过本地邮箱的 600 KB 限制".into());
    }
    Ok(
        json!({"from":from,"to":to,"subject":subject,"sender":sender,"body":body,
        "date":date,"attachments":attachments,"converted":plain.is_none()&&html.is_some()}),
    )
}

fn text<'a>(data: &'a Value, key: &str) -> &'a str {
    data[key].as_str().unwrap_or_default()
}

fn encode(text: &str) -> String {
    url::form_urlencoded::byte_serialize(text.as_bytes())
        .collect::<String>()
        .replace('+', "%20")
}

fn compose_url(data: &Value) -> Result<String, String> {
    let mut addresses = Vec::new();
    let subject = text(data, "subject");
    let body = text(data, "body");
    let to = text(data, "to");
    if subject.chars().any(char::is_control)
        || to.chars().any(char::is_control)
        || body.contains('\0')
    {
        return Err("邮件中包含不支持的控制字符".into());
    }
    for address in to
        .split([',', ';', '，', '；'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let (user, domain) = address.split_once('@').ok_or("请填写完整邮箱地址")?;
        if user.is_empty()
            || user.starts_with(['.', '-'])
            || user.ends_with('.')
            || address.contains("..")
            || !user
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._+-".contains(&b))
            || domain.is_empty()
            || domain.split('.').any(|s| {
                s.is_empty()
                    || s.starts_with('-')
                    || s.ends_with('-')
                    || !s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
            || address.len() > 254
            || addresses.len() >= 25
        {
            return Err("请使用普通邮箱地址，多位收件人用逗号分隔，最多 25 位".into());
        }
        addresses.push(address);
    }
    if addresses.is_empty() {
        return Err("请先填写收件人".into());
    }
    let outlook = match text(data, "client") {
        "outlook" => true,
        "default" => false,
        _ => return Err("不支持的邮件客户端".into()),
    };
    let recipients = addresses.join(",");
    let base = if outlook {
        format!(
            "https://outlook.live.com/mail/0/deeplink/compose?to={}&",
            encode(&recipients)
        )
    } else {
        format!("mailto:{recipients}?")
    };
    let url = format!(
        "{base}subject={}&body={}",
        encode(subject),
        encode(&body.replace("\r\n", "\n").replace('\n', "\r\n"))
    );
    if url.len() > if outlook { 7800 } else { 1900 } {
        return Err("内容超出客户端链接长度限制，请导出 EML 或复制正文到邮箱".into());
    }
    Ok(url)
}

fn external(target: &str) -> Result<Value, String> {
    let _com = crate::system::Apartment::new();
    let wide: Vec<_> = target.encode_utf16().chain([0]).collect();
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
        nShow: SW_SHOWNORMAL,
        lpFile: wide.as_ptr(),
        ..Default::default()
    };
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        return Err("无法打开邮件客户端，请检查 Windows 默认应用设置".into());
    }
    Ok(Value::Null)
}

fn eml(data: &Value) -> Result<String, String> {
    let mut out = String::new();
    if data["draft"] == true {
        out.push_str("X-Unsent: 1\r\n");
    }
    for key in ["From", "To", "Date"] {
        let value = header(text(data, &key.to_ascii_lowercase()));
        if !value.is_empty() {
            out.push_str(&format!("{key}: {value}\r\n"));
        }
    }
    let subject = header(text(data, "subject"));
    let mut words = Vec::new();
    let mut chunk = String::new();
    for c in subject.chars() {
        if chunk.len() + c.len_utf8() > 42 {
            words.push(format!(
                "=?UTF-8?B?{}?=",
                BASE64_STANDARD.encode(chunk.as_bytes())
            ));
            chunk.clear();
        }
        chunk.push(c);
    }
    if !chunk.is_empty() {
        words.push(format!(
            "=?UTF-8?B?{}?=",
            BASE64_STANDARD.encode(chunk.as_bytes())
        ));
    }
    out.push_str(&format!("Subject: {}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n",words.join("\r\n ")));
    let body = text(data, "body");
    if body.len() > MAX_TEXT {
        return Err("正文过长".into());
    }
    let b64 = BASE64_STANDARD.encode(body.replace("\r\n", "\n").replace('\n', "\r\n"));
    for line in b64.as_bytes().chunks(76) {
        out.push_str(std::str::from_utf8(line).unwrap_or_default());
        out.push_str("\r\n");
    }
    Ok(out)
}

fn export(data: &Value) -> Result<Value, String> {
    let body = eml(data)?;
    let mut title = header(text(data, "subject"))
        .chars()
        .filter(|c| c.is_alphanumeric() || " -_".contains(*c))
        .take(48)
        .collect::<String>();
    if title.trim().is_empty() {
        title = "邮件".into();
    }
    crate::documents::export_mail(&format!("{title}.eml"), &body)
}

pub fn handle(action: &str, data: &Value) -> Result<Value, String> {
    match action {
        "mail.import" => parse(data),
        "mail.export" => export(data),
        "mail.compose" => external(&compose_url(data)?),
        "mail.outlook" => external("https://outlook.live.com/mail/"),
        _ => Err("未知邮件操作".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn copy_round_trip() {
        let text = "中文邮件主题".repeat(12);
        let msg =
            json!({"to":"reader@example.org","subject":text,"body":"文本\n<hello>","draft":true});
        let encoded = BASE64_STANDARD.encode(eml(&msg).unwrap());
        let copy = parse(&json!({"base64":encoded})).unwrap();
        assert_eq!(copy["body"], msg["body"]);
        assert_eq!(copy["subject"], msg["subject"]);
    }
    #[test]
    fn strict_compose() {
        let msg =
            json!({"to":"a+b@example.org", "client":"default","subject":"x&bcc=foo","body":"a b"});
        assert_eq!(
            compose_url(&msg).unwrap(),
            "mailto:a+b@example.org?subject=x%26bcc%3Dfoo&body=a%20b"
        );
        for bad in [
            "file:///a",
            "a@example.org?bcc=x",
            "a@example.org\nx:b@example.org",
        ] {
            assert!(compose_url(&json!({"client":"default","to":bad})).is_err());
        }
    }
    #[test]
    fn untrusted_mail() {
        let fixture="Subject: example\r\nContent-Type: multipart/mixed; boundary=test\r\n\r\n--test\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<body><script>hidden</script><img src=\"https://example.org\">Hello</body>\r\n--test\r\nContent-Type: text/plain\r\nContent-Disposition: attachment; filename=a.txt\r\n\r\nsecret\r\n--test--\r\n";
        let result = parse(&json!({"base64":BASE64_STANDARD.encode(fixture)})).unwrap();
        assert_eq!(result["body"], "Hello");
        assert_eq!(result["attachments"], 1);
    }
}
