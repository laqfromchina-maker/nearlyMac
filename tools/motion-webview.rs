//! Optional component test. This is a separate, local-only WebView2 with no
//! access to the desktop's profile, IPC handlers, folders or system settings.
use std::time::{Duration, Instant};
use tao::{
    dpi::{LogicalSize, PhysicalPosition},
    event::Event,
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::{
        run_return::EventLoopExtRunReturn,
        windows::{EventLoopBuilderExtWindows, WindowBuilderExtWindows},
    },
    window::WindowBuilder,
};
use wry::{WebContext, WebViewBuilder};

#[test]
#[ignore = "requires a Windows desktop with WebView2"]
fn motion_webview() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let logs = dir.join("target/verification-logs");
    let mut event_loop = EventLoopBuilder::<String>::with_user_event()
        .with_any_thread(true)
        .build();
    let proxy = event_loop.create_proxy();
    // Hidden views can be throttled independently of the visible desktop.
    // Opt into a brief non-focusing, on-screen check for a useful comparison.
    let visible = std::env::var("NEARLYMAC_VISIBLE_MOTION_TEST").as_deref() == Ok("1");
    let offset = if visible { 65 } else { -12000 };
    let win = WindowBuilder::new()
        .with_title("nearlyMac motion test")
        .with_visible(visible)
        .with_focused(false)
        .with_skip_taskbar(true)
        .with_decorations(false)
        .with_position(PhysicalPosition::new(offset, offset))
        .with_inner_size(LogicalSize::new(1200, 820))
        .build(&event_loop)
        .unwrap();
    let html = std::fs::read_to_string(dir.join("tools/motion-fixture.html"))
        .unwrap()
        .replace(
            "/* motion */",
            &std::fs::read_to_string(dir.join("ui/motion.js")).unwrap(),
        );
    let mut context = WebContext::new(Some(logs.join("motion-profile")));
    let _view = WebViewBuilder::new_with_web_context(&mut context)
        .with_html(html)
        .with_focused(false)
        .with_ipc_handler(move |req| {
            let _ = proxy.send_event(req.body().clone());
        })
        .build(&win)
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(22);
    let mut result = String::new();
    event_loop.run_return(|event, _, flow| {
        *flow = ControlFlow::WaitUntil(deadline);
        if let Event::UserEvent(msg) = event {
            if let Some(log) = msg.strip_prefix("log:") {
                println!("{log}");
            } else if let Some(frame) = msg.strip_prefix("sample:") {
                use base64::Engine;
                let bytes = base64::engine::general_purpose::STANDARD
                    .decode(frame)
                    .unwrap();
                assert!(bytes.len() < 5_000_000 && bytes.starts_with(b"\x89PNG"));
                std::fs::write(logs.join("motion-sample.png"), bytes).unwrap();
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
}
