use std::process::{Child, Command};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

pub struct SidecarManager {
    child: Mutex<Option<Child>>,
}

impl SidecarManager {
    pub fn new() -> Self {
        Self {
            child: Mutex::new(None),
        }
    }

    pub fn start(&self, app: &AppHandle) -> Result<(), String> {
        let mut lock = self.child.lock().map_err(|e| e.to_string())?;
        if lock.is_some() {
            return Ok(());
        }

        let server_path = app
            .path()
            .resource_dir()
            .map(|p| p.join("dist").join("server").join("index.mjs"))
            .unwrap_or_else(|_| std::path::PathBuf::from("dist/server/index.mjs"));

        let mut cmd = Command::new("node");
        cmd.arg(&server_path);
        cmd.env("PORT", "16800");
        cmd.env("MOTRIX_TARGET", "server");
        cmd.env("NODE_ENV", "production");

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        match cmd.spawn() {
            Ok(child) => {
                log::info!("KAROX Core Node sidecar spawned (PID: {})", child.id());
                *lock = Some(child);
                Ok(())
            }
            Err(e) => {
                log::warn!("Could not spawn node sidecar directly (may run independently in dev): {}", e);
                Ok(())
            }
        }
    }

    pub fn stop(&self) {
        if let Ok(mut lock) = self.child.lock() {
            if let Some(mut child) = lock.take() {
                log::info!("Stopping KAROX Core Node sidecar (PID: {})...", child.id());
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

impl Drop for SidecarManager {
    fn drop(&mut self) {
        self.stop();
    }
}
