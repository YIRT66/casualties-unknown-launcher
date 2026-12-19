fn main() {
    // MinGW windres 无法可靠读取带中文的绝对图标路径。
    let icon = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    std::fs::copy("icons/icon.ico", &icon).unwrap();
    let windows = tauri_build::WindowsAttributes::new().window_icon_path(icon);
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows)).unwrap();
}
