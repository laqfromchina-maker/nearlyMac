fn main() {
    println!("cargo:rerun-if-changed=assets/luma.ico");
    winresource::WindowsResource::new()
        .set_icon("assets/luma.ico")
        .set("FileDescription", "nearlyMac 桌面")
        .set("ProductName", "nearlyMac")
        .compile()
        .expect("无法生成 Windows 资源，请检查 Windows SDK");
}
