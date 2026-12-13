//! Offline x86-64 macOS self-check. Uses AppKit through the public
//! Objective-C ABI, does not show a window or access any files or devices.
//! Build with tools/compat/build-sample.ps1 without an Apple SDK.
#![no_std]
#![no_main]
use core::ffi::{c_char, c_int, c_void, CStr};
type Id = *mut c_void;
#[repr(C)]
struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}
extern "C" {
    fn puts(text: *const c_char) -> c_int;
    fn objc_getClass(name: *const c_char) -> Id;
    fn sel_registerName(name: *const c_char) -> Id;
    fn objc_msgSend();
    static NSApp: Id;
}

#[panic_handler]
fn abort(_: &core::panic::PanicInfo<'_>) -> ! {
    loop {
        core::hint::spin_loop()
    }
}

// In this target's Objective-C ABI the cast matches the selector's actual
// signature, including the by-value NSRect and signed-char BOOL.
macro_rules! message {
    ($obj:expr, $selector:expr, $ret:ty $(,$ty:ty => $value:expr)* $(,)?) => {{
        let send:unsafe extern "C" fn(Id, Id, $($ty),*) -> $ret =
            core::mem::transmute(objc_msgSend as *const ());
        send($obj,sel_registerName($selector.as_ptr()),$($value),*)
    }};
}
unsafe fn class(name: &CStr) -> Id {
    objc_getClass(name.as_ptr())
}
#[no_mangle]
pub unsafe extern "C" fn main() -> c_int {
    puts(c"nearlyMac.check.macho".as_ptr());
    let app_class = class(c"NSApplication");
    let win_class = class(c"NSWindow");
    let text_class = class(c"NSTextField");
    let string_class = class(c"NSString");
    if app_class.is_null() || win_class.is_null() || text_class.is_null() || string_class.is_null()
    {
        return 10;
    }
    puts(c"nearlyMac.check.objc".as_ptr());
    let shared = message!(app_class, c"sharedApplication", Id);
    if shared.is_null() || NSApp != shared {
        return 11;
    }
    let label = message!(string_class,c"stringWithUTF8String:",Id,*const c_char => c"nearlyMac AppKit".as_ptr());
    if label.is_null() {
        return 12;
    }
    let window = message!(message!(win_class,c"alloc",Id),c"initWithContentRect:styleMask:backing:defer:",Id,
        Rect=>Rect{x:0.,y:0.,w:340.,h:160.},usize=>3,usize=>2,i8=>1);
    if window.is_null() {
        return 20;
    }
    message!(window,c"setTitle:",(),Id=>label);
    let title = message!(window, c"title", Id);
    let view = message!(window, c"contentView", Id);
    if view.is_null() || title.is_null() || message!(title,c"isEqualToString:",i8,Id=>label) == 0 {
        return 21;
    }
    puts(c"nearlyMac.check.window".as_ptr());
    let text = message!(message!(text_class,c"alloc",Id),c"initWithFrame:",Id,Rect=>Rect{x:12.,y:40.,w:260.,h:24.});
    if text.is_null() {
        return 30;
    }
    message!(text,c"setStringValue:",(),Id=>label);
    message!(view,c"addSubview:",(),Id=>text);
    let value = message!(text, c"stringValue", Id);
    let parent = message!(text, c"superview", Id);
    if parent != view || value.is_null() || message!(value,c"isEqualToString:",i8,Id=>label) == 0 {
        return 31;
    }
    puts(c"nearlyMac.check.control".as_ptr());
    0
}
