use super::StagingMode;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreSettings {
    pub default_save_dir: String,
    #[serde(default)]
    pub download_staging_mode: StagingMode,
    #[serde(default)]
    pub temp_download_dir: String,
    #[serde(default = "default_concurrent")]
    pub max_concurrent_downloads: usize,
    #[serde(default = "default_connections")]
    pub connections_per_file: u32,
    #[serde(default = "default_retries")]
    pub retry_count: u32,
    #[serde(default)]
    pub speed_limit_bps: u64,
    #[serde(default)]
    pub limited_mode: bool,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_start_tab")]
    pub start_tab: String,
    #[serde(default = "default_true")]
    pub notify_on_complete: bool,
    #[serde(default = "default_true")]
    pub watch_clipboard: bool,
    #[serde(default = "default_true")]
    pub resume_on_start: bool,
}

fn default_concurrent() -> usize {
    5
}
fn default_connections() -> u32 {
    8
}
fn default_retries() -> u32 {
    5
}
fn default_theme() -> String {
    "dark".to_string()
}
fn default_language() -> String {
    "en-US".to_string()
}
fn default_start_tab() -> String {
    "downloads".to_string()
}
fn default_true() -> bool {
    true
}

impl Default for CoreSettings {
    fn default() -> Self {
        let save_dir = default_downloads_dir();
        Self {
            default_save_dir: save_dir,
            download_staging_mode: StagingMode::Direct,
            temp_download_dir: String::new(),
            max_concurrent_downloads: default_concurrent(),
            connections_per_file: default_connections(),
            retry_count: default_retries(),
            speed_limit_bps: 0,
            limited_mode: false,
            theme: default_theme(),
            language: default_language(),
            start_tab: default_start_tab(),
            notify_on_complete: true,
            watch_clipboard: true,
            resume_on_start: true,
        }
    }
}

fn default_downloads_dir() -> String {
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let candidate = std::path::PathBuf::from(home).join("Downloads");
        return candidate.to_string_lossy().to_string();
    }
    "Downloads".to_string()
}
