//! Starts the actual shell scripts in an isolated WebView2 with mock RPC.
//! Only reads local UI assets. It cannot change user settings or read user data.
use std::{
    borrow::Cow,
    fs,
    path::PathBuf,
    time::{Duration, Instant},
};
use tao::{
    dpi::{LogicalSize, PhysicalPosition},
    event::Event,
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    platform::{
        run_return::EventLoopExtRunReturn,
        windows::{EventLoopBuilderExtWindows, WindowBuilderExtWindows},
    },
    window::WindowBuilder,
};
use webview2_com::{
    CapturePreviewCompletedHandler,
    Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
};
use windows::Win32::{
    System::Com::{STREAM_SEEK_END, STREAM_SEEK_SET},
    UI::Shell::SHCreateMemStream,
};
use wry::{
    http::Response, WebContext, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows,
};

fn capture(view: &wry::WebView, file: PathBuf, events: EventLoopProxy<String>) {
    unsafe {
        let stream = SHCreateMemStream(None).unwrap();
        let data = stream.clone();
        let callback = CapturePreviewCompletedHandler::create(Box::new(move |result| {
            result?;
            let mut size = 0;
            data.Seek(0, STREAM_SEEK_END, Some(&mut size))?;
            data.Seek(0, STREAM_SEEK_SET, None)?;
            let mut buf = vec![0u8; size.min(20_000_000) as usize];
            let mut n = 0;
            data.Read(buf.as_mut_ptr().cast(), buf.len() as u32, Some(&mut n))
                .ok()?;
            if n == size as u32 && buf.starts_with(b"\x89PNG") && fs::write(&file, buf).is_ok() {
                let _ = events.send_event("captured".to_owned());
            } else {
                let _ = events.send_event("failed to capture test surface".into());
            }
            Ok(())
        }));
        view.controller()
            .CoreWebView2()
            .unwrap()
            .CapturePreview(
                COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                &stream,
                &callback,
            )
            .unwrap();
    }
}

#[path = "../src/wallpapers.rs"]
mod wallpapers;

fn asset(path: &str) -> Response<Cow<'static, [u8]>> {
    let base = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let name = path.trim_start_matches('/');
    let valid = name
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        && !name.contains("..");
    let (kind, bytes) = if name.is_empty() {
        let html = fs::read_to_string(base.join("ui/index.html"))
            .unwrap()
            .replace("<head>", r#"<head><script src="mocks.js"></script>"#)
            .replace(
                "</head>",
                r#"<script defer src="fixture.js"></script></head>"#,
            );
        ("text/html; charset=utf-8", html.into_bytes())
    } else if matches!(name, "mocks.js" | "fixture.js") {
        (
            "text/javascript",
            fs::read(base.join(format!("tools/desktop-{name}"))).unwrap(),
        )
    } else if let Some((mime, data)) = wallpapers::image(path) {
        (mime, data.to_vec())
    } else if valid {
        let kind = match name.rsplit('.').next().unwrap() {
            "js" => "text/javascript",
            "css" => "text/css",
            "png" => "image/png",
            "svg" => "image/svg+xml",
            _ => "application/octet-stream",
        };
        let bucket = if matches!(name, "coast.png" | "wave.svg") {
            "assets"
        } else {
            "ui"
        };
        let mut data = fs::read(base.join(bucket).join(name)).unwrap_or_default();
        if name == "common.js" {
            data = String::from_utf8(data)
                .unwrap()
                .replace(
                    "function rpc(action, data = {}) {",
                    "function rpc(action, data = {}) {return window.mockRpc(action,data);",
                )
                .into_bytes();
        }
        (kind, data)
    } else {
        ("application/octet-stream", Vec::new())
    };
    Response::builder().header("Content-Type",kind)
        .header("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src data: blob:; object-src 'none'; frame-src 'none'; base-uri 'none'")
        .status(if bytes.is_empty(){404}else{200}).body(Cow::Owned(bytes)).unwrap()
}

#[test]
#[ignore = "runs a local-only, synthetic-data Windows WebView2 desktop"]
fn desktop_webview() {
    let base = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let logs = base.join("target/verification-logs");
    fs::create_dir_all(&logs).unwrap();
    let mut event_loop = EventLoopBuilder::<String>::with_user_event()
        .with_any_thread(true)
        .build();
    let proxy = event_loop.create_proxy();
    let events = proxy.clone();
    let win = WindowBuilder::new()
        .with_title("nearlyMac UI test")
        .with_visible(false)
        .with_focused(false)
        .with_skip_taskbar(true)
        .with_decorations(false)
        .with_position(PhysicalPosition::new(-12000, -12000))
        .with_inner_size(LogicalSize::new(1220, 820))
        .build(&event_loop)
        .unwrap();
    let mut context = WebContext::new(Some(logs.join("desktop-profile")));
    let view = WebViewBuilder::new_with_web_context(&mut context)
        .with_custom_protocol("luma".to_owned(), |_, request| asset(request.uri().path()))
        .with_https_scheme(true)
        .with_url("luma://localhost/")
        .with_navigation_handler(|s| s == "https://luma.localhost/")
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_focused(false)
        .with_ipc_handler(move |req| {
            let _ = proxy.send_event(req.body().clone());
        })
        .build(&win)
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(60);
    let mut result = String::new();
    let mut signals = [false; 4];
    event_loop.run_return(|event, _, flow| {
        *flow = ControlFlow::WaitUntil(deadline);
        if let Event::UserEvent(msg) = event {
            if msg.starts_with("[0,\"layers\",") {
                let packet: serde_json::Value = serde_json::from_str(&msg).unwrap();
                let layout = &packet[2];
                let panes = layout["panes"].as_array().unwrap();
                signals[0] |= layout["raise"] == "settings";
                signals[1] |= layout["retire"] == "settings";
                signals[2] |= panes.len() >= 2;
                signals[3] |= layout["cover"] == true;
                for pane in panes {
                    assert!(pane["w"].as_f64().unwrap() > 0. && pane["h"].as_f64().unwrap() > 0.);
                    if let Some(points) = pane["polygon"].as_array() {
                        assert!((3..=96).contains(&points.len()));
                    }
                }
            } else if let Some(log) = msg.strip_prefix("log:") {
                println!("{log}");
            } else if let Some(name) = msg.strip_prefix("capture:") {
                assert!(name.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'));
                capture(&view, logs.join(format!("ui-{name}.png")), events.clone());
            } else if msg == "captured" {
                view.evaluate_script("window.nextCapture?.()").unwrap();
            } else {
                result = msg;
                *flow = ControlFlow::Exit;
            }
        }
        if Instant::now() >= deadline {
            *flow = ControlFlow::Exit;
        }
    });
    assert_eq!(result, "ok");
    assert_eq!(
        signals, [true; 4],
        "missing layer IPC for raise, retire, overlapping panes or overlay"
    );
}
