use tauri::{AppHandle, Manager, WebviewWindow};

#[tauri::command]
pub fn show_add_task(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("add-task") {
        #[cfg(target_os = "windows")]
        {
            let _ = win.set_always_on_top(true);
            let _ = win.show();
            let _ = win.set_focus();
            let app_clone = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(200));
                if let Some(w) = app_clone.get_webview_window("add-task") {
                    let _ = w.set_always_on_top(false);
                }
            });
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = win.show();
            let _ = win.set_focus();
        }
        Ok(())
    } else {
        Err("add-task window not found".into())
    }
}

#[tauri::command]
pub fn hide_add_task(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("add-task") {
        let _ = win.hide();
        Ok(())
    } else {
        Err("add-task window not found".into())
    }
}

pub fn apply_native_window_vibrancy(window: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        use window_vibrancy::{apply_acrylic, apply_mica};
        // Try Mica on Windows 11; fall back to Acrylic
        if apply_mica(window, None).is_err() {
            let _ = apply_acrylic(window, Some((25, 25, 25, 180)));
        }
    }
}
