//! Small, original macOS console program for testing the offline Scion integration.
//! Build with tools/compat/build-sample.ps1. No Apple SDK or system binaries used.
#![no_std]
#![no_main]
use core::ffi::{c_char,c_int};
extern "C" {fn puts(s:*const c_char)->c_int;}
#[panic_handler]
fn abort(_: &core::panic::PanicInfo<'_>)->! {loop{core::hint::spin_loop()}}
#[no_mangle]
pub extern "C" fn main()->c_int{
    unsafe{puts(c"nearlyMac: Hello from a Rust macOS Mach-O!".as_ptr());}
    0
}
