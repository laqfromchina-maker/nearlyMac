use super::*;
use serde_json::json;
use std::{
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    process::{Command, Stdio},
};
use windows_sys::{w, Win32::UI::WindowsAndMessaging::*};

fn contains(region: &Region, x: i32, y: i32) -> bool {
    unsafe { PtInRegion(region.0, x, y) != 0 }
}
fn app(hwnd: usize, rect: Bounds) -> Entry {
    Entry::App {
        hwnd,
        rect,
        radius: 0,
    }
}

#[test]
fn alternating_overlaps_respect_the_whole_order() {
    let mut layout = Layout::default();
    layout.panes.insert(1, Shape::Box([60, 60, 240, 230], 0));
    layout.panes.insert(2, Shape::Box([200, 100, 420, 220], 12));
    let order = [
        Entry::Marker(2),
        app(4, [130, 45, 380, 260]),
        Entry::Marker(1),
        app(3, [0, 0, 300, 300]),
    ];
    let area = layout.compose([0, 0, 480, 320], &order).unwrap();
    assert!(!contains(&area, 24, 24)); // rear native
    assert!(contains(&area, 80, 100)); // rear local
    assert!(!contains(&area, 156, 110)); // front native
    assert!(contains(&area, 216, 110)); // front local
    assert!(!contains(&area, 201, 100)); // through its rounded corner
    assert!(contains(&area, 450, 305)); // wallpaper
    layout.overlays.push(Shape::Box([140, 100, 170, 138], 4));
    let menu = layout.compose([0, 0, 480, 320], &order).unwrap();
    assert!(contains(&menu, 156, 110));
    assert!(!contains(&menu, 175, 110));
}
#[test]
fn fractional_dpi_and_motion_dont_punch_a_rectangular_block() {
    let desktop = [0, 0, 1500, 900];
    let shape = json!({"x":10.5,"y":20.5,"w":200,"h":240,"radius":12});
    assert_eq!(
        Shape::parse(&shape, 1.5, desktop),
        Some(Shape::Box([15, 30, 316, 391], 18))
    );
    let animated =
        json!({"x":10,"y":10,"w":300,"h":300,"polygon":[[10,10],[310,10],[180,310],[160,310]]});
    let clip = Shape::parse(&animated, 1.5, desktop)
        .unwrap()
        .region()
        .unwrap();
    assert!(contains(&clip, 250, 445));
    assert!(!contains(&clip, 36, 445));
    assert!(Shape::parse(
        &json!({"x":10,"y":0,"w":10,"h":5,"polygon":[[1,1]]}),
        1.,
        desktop
    )
    .is_none());
}

// Exercise EnumWindows and the actual HRGN assigned to our host against two
// independent windows owned by another process. No user windows are touched.
struct Fixture(HWND);
impl Drop for Fixture {
    fn drop(&mut self) {
        unsafe {
            DestroyWindow(self.0);
        }
    }
}
impl Fixture {
    fn new(x: i32, y: i32, w: i32, h: i32, owner: HWND) -> Self {
        unsafe {
            let left = GetSystemMetrics(SM_XVIRTUALSCREEN) - 1800;
            let top = GetSystemMetrics(SM_YVIRTUALSCREEN) - 1600;
            let hwnd = CreateWindowExW(
                0,
                // Static controls return HTTRANSPARENT to their own thread.
                w!("Button"),
                w!("nearlyMac test"),
                WS_POPUP,
                left + x,
                top + y,
                w,
                h,
                owner,
                null_mut(),
                null_mut(),
                null_mut(),
            );
            assert!(!hwnd.is_null());
            Self(hwnd)
        }
    }
    fn show(&self) {
        assert_ne!(
            unsafe {
                SetWindowPos(
                    self.0,
                    HWND_TOP,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOMOVE | SWP_NOSIZE,
                )
            },
            0
        );
    }
    fn region(&self) -> Region {
        let current = Shape::Box([0; 4], 0).region().unwrap();
        assert_ne!(unsafe { GetWindowRgn(self.0, current.0) }, RGN_ERROR);
        current
    }
}

fn foreign_pair() {
    let owner1 = Marker::new().unwrap();
    let owner2 = Marker::new().unwrap();
    let a = Fixture::new(0, 0, 300, 300, owner1.id() as HWND);
    let b = Fixture::new(130, 45, 250, 215, owner2.id() as HWND);
    for line in std::io::stdin().lock().lines() {
        match line.unwrap().as_str() {
            "a" => a.show(),
            "b" => b.show(),
            "move" => unsafe {
                assert_ne!(
                    SetWindowPos(
                        b.0,
                        null_mut(),
                        GetSystemMetrics(SM_XVIRTUALSCREEN) - 1800 + 270,
                        GetSystemMetrics(SM_YVIRTUALSCREEN) - 1600 + 45,
                        0,
                        0,
                        SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER
                    ),
                    0
                );
            },
            "hide" => unsafe {
                ShowWindow(b.0, SW_HIDE);
            },
            _ => break,
        }
        println!("fixture-ok");
        std::io::stdout().flush().unwrap();
    }
}

#[test]
#[ignore = "requires an interactive Win32 desktop; off-screen windows only"]
fn native_interleaving() {
    use windows_sys::Win32::UI::HiDpi::*;
    unsafe {
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
    const CHILD: &str = "NEARLYMAC_Z_TEST_CHILD";
    if std::env::var_os(CHILD).is_some() {
        return foreign_pair();
    }
    let mut process = Command::new(std::env::current_exe().unwrap())
        .args([
            "--ignored",
            "--exact",
            "layers::tests::native_interleaving",
            "--nocapture",
            "--test-threads=1",
        ])
        .env(CHILD, "1")
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = process.stdin.take().unwrap();
    let mut lines = BufReader::new(process.stdout.take().unwrap()).lines();
    let mut command = |s: &str| {
        writeln!(&mut stdin, "{s}").unwrap();
        loop {
            let line = lines.next().expect("test window process exited").unwrap();
            if line.contains("fixture-ok") {
                break;
            }
        }
    };
    let host_owner = Marker::new().unwrap();
    let host = Fixture::new(0, 0, 480, 320, host_owner.id() as HWND);
    host.show();
    let mut stack = Layers::new(host.0);
    command("a");
    let lower = json!({"id":"finder","x":60,"y":60,"w":180,"h":170});
    let upper = json!({"id":"settings","x":200,"y":100,"w":220,"h":120});
    let mut state = json!({"alive":["finder"],"panes":[lower],"overlays":[],"raise":"finder"});
    stack.update(&state, 1.);
    assert_eq!(stack.order.len(), 2);
    assert!(contains(&host.region(), 80, 100));
    command("b");
    host.show();
    state = json!({"alive":["finder","settings"],"panes":[lower,upper],"overlays":[],"raise":"settings"});
    stack.update(&state, 1.);
    assert_eq!(stack.order.len(), 4, "Z order {:?}", stack.order);
    let at = |x, y| unsafe {
        WindowFromPoint(POINT {
            x: stack.extent[0] + x,
            y: stack.extent[1] + y,
        }) as usize
    };
    let hits = [
        at(24, 24),
        at(80, 100),
        at(156, 110),
        at(216, 110),
        at(450, 305),
    ];
    let [Entry::Marker(_), Entry::App { hwnd: front, .. }, Entry::Marker(_), Entry::App { hwnd: back, .. }] =
        stack.order[..]
    else {
        panic!("expected alternating windows, got {:?}", stack.order)
    };
    let own = host.0 as usize;
    assert_eq!(
        hits,
        [back, own, front, own, own],
        "Win32 hit tests must follow the clip"
    );
    let tasks = stack.switch_order();
    assert_eq!(tasks[0], "settings");
    assert_eq!(tasks[2], "finder");
    assert!(tasks[1].ends_with(&format!("-{front:x}")));
    assert!(tasks[3].ends_with(&format!("-{back:x}")));
    let r = host.region();
    assert!(
        !contains(&r, 24, 24)
            && contains(&r, 80, 100)
            && !contains(&r, 156, 110)
            && contains(&r, 216, 110)
            && contains(&r, 450, 305)
    );
    assert_eq!(stack.menu_gaps(29), vec![[0, 0, 300, 29]]);
    state =
        json!({"alive":["finder","settings"],"panes":[lower],"overlays":[],"retire":"settings"});
    stack.update(&state, 1.);
    assert!(!contains(&host.region(), 216, 110));
    command("move");
    stack.refresh();
    assert!(contains(&host.region(), 156, 110));
    command("a");
    stack.refresh();
    assert!(!contains(&host.region(), 80, 100));
    state["raise"] = json!("finder");
    stack.update(&state, 1.);
    assert!(contains(&host.region(), 80, 100));
    command("hide");
    stack.refresh();
    assert!(contains(&host.region(), 350, 100));
    state["cover"] = json!(true);
    stack.update(&state, 1.);
    assert!(!stack.clipped);
    drop(stdin);
    assert!(process.wait().unwrap().success());
}
