use tauri::{AppHandle, Emitter};

pub fn is_downloadable_url(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("ftp://")
        || lower.starts_with("magnet:?")
        || lower.starts_with("sftp://")
        || lower.starts_with("ed2k://")
}

#[cfg(target_os = "windows")]
pub fn start_clipboard_monitor(app: AppHandle) {
    std::thread::spawn(move || {
        use windows::core::PCWSTR;
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::System::DataExchange::{
            AddClipboardFormatListener, CloseClipboard, GetClipboardData, IsClipboardFormatAvailable,
            OpenClipboard, RemoveClipboardFormatListener,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW,
            RegisterClassW, HWND_MESSAGE, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WNDCLASSW,
        };

        unsafe extern "system" fn wnd_proc(
            hwnd: HWND,
            msg: u32,
            wparam: WPARAM,
            lparam: LPARAM,
        ) -> LRESULT {
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }

        let class_name: Vec<u16> = "KAROX_CLIPBOARD_LISTENER\0".encode_utf16().collect();

        unsafe {
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
                lpszClassName: PCWSTR(class_name.as_ptr()),
                ..Default::default()
            };
            RegisterClassW(&wc);

            let hwnd = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                PCWSTR(class_name.as_ptr()),
                PCWSTR(class_name.as_ptr()),
                WINDOW_STYLE(0),
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                None,
                None,
                None,
            );

            if hwnd.is_err() {
                log::warn!("Could not create message-only window for clipboard listener");
                return;
            }
            let hwnd = hwnd.unwrap();

            if AddClipboardFormatListener(hwnd).is_err() {
                log::warn!("Could not add clipboard format listener");
                let _ = DestroyWindow(hwnd);
                return;
            }

            let mut msg = MSG::default();
            let mut last_copied = String::new();

            const WM_CLIPBOARDUPDATE: u32 = 0x031D;
            const CF_UNICODETEXT: u32 = 13;

            while GetMessageW(&mut msg, HWND(std::ptr::null_mut()), 0, 0).as_bool() {
                if msg.message == WM_CLIPBOARDUPDATE {
                    if IsClipboardFormatAvailable(CF_UNICODETEXT).is_ok()
                        && OpenClipboard(hwnd).is_ok()
                    {
                        let handle = GetClipboardData(CF_UNICODETEXT);
                        if let Ok(h) = handle {
                            let ptr = h.0 as *const u16;
                            if !ptr.is_null() {
                                let mut len = 0;
                                while *ptr.add(len) != 0 {
                                    len += 1;
                                }
                                let slice = std::slice::from_raw_parts(ptr, len);
                                if let Ok(text) = String::from_utf16(slice) {
                                    let trimmed = text.trim().to_string();
                                    if trimmed != last_copied && is_downloadable_url(&trimmed) {
                                        last_copied = trimmed.clone();
                                        log::info!("Clipboard URL detected: {}", last_copied);
                                        let _ = app.emit("clipboard:url", &last_copied);
                                        let _ = crate::window::show_add_task(app.clone());
                                    }
                                }
                            }
                        }
                        let _ = CloseClipboard();
                    }
                }
                DispatchMessageW(&msg);
            }

            let _ = RemoveClipboardFormatListener(hwnd);
            let _ = DestroyWindow(hwnd);
        }
    });
}

#[cfg(not(target_os = "windows"))]
pub fn start_clipboard_monitor(_app: AppHandle) {
    // Non-Windows stub
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_downloadable_url() {
        assert!(is_downloadable_url("https://example.com/file.zip"));
        assert!(is_downloadable_url("http://example.com/iso.img"));
        assert!(is_downloadable_url("ftp://ftp.gnu.org/archive.tar.gz"));
        assert!(is_downloadable_url("magnet:?xt=urn:btih:1234567890abcdef"));
        assert!(!is_downloadable_url("hello world"));
        assert!(!is_downloadable_url(""));
        assert!(!is_downloadable_url("c:\\documents\\file.txt"));
    }
}
