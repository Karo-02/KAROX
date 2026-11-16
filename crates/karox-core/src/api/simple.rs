#[flutter_rust_bridge::frb(init)]
pub fn init_app() {
    flutter_rust_bridge::setup_default_user_utils();
}

pub fn get_core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

pub fn greet(name: String) -> String {
    format!("Hello, {}! KAROX Core (Rust) is running.", name)
}
