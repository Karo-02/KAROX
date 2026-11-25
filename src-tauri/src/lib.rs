pub mod clipboard;
mod sidecar;
pub mod tray;
pub mod window;

use sidecar::SidecarManager;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let sidecar_manager = SidecarManager::new();

  tauri::Builder::default()
    .manage(sidecar_manager)
    .invoke_handler(tauri::generate_handler![
      window::show_add_task,
      window::hide_add_task
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      // Apply native Windows Mica / Acrylic vibrancy to main window
      if let Some(main_win) = app.get_webview_window("main") {
        window::apply_native_window_vibrancy(&main_win);
      }

      // Setup native system tray
      let _ = tray::setup_tray(app.handle());

      // Start zero-overhead Win32 clipboard listener
      clipboard::start_clipboard_monitor(app.handle().clone());

      // Start the host-neutral Node Core sidecar
      let state = app.state::<SidecarManager>();
      let _ = state.start(app.handle());

      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
