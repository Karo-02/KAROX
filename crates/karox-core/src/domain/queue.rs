use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadQueue {
    pub id: String,
    pub name: String,
    #[serde(default = "default_icon")]
    pub icon: String,
    pub max_concurrent: usize,
    #[serde(default = "default_retries")]
    pub max_retries: u32,
    #[serde(default)]
    pub speed_limit_bps: u64,
    #[serde(default)]
    pub schedule_mode: String,
    #[serde(default)]
    pub schedule_start: String,
    #[serde(default)]
    pub schedule_stop: String,
    #[serde(default)]
    pub post_action: String,
    pub is_active: bool,
    pub task_ids: Vec<String>,
}

fn default_icon() -> String {
    "bolt".to_string()
}

fn default_retries() -> u32 {
    3
}

impl DownloadQueue {
    pub fn new(id: impl Into<String>, name: impl Into<String>) -> Self {
        let id_str = id.into();
        let icon = if id_str == "main" {
            "bolt".to_string()
        } else if id_str.contains("night") {
            "moon".to_string()
        } else {
            "inbox".to_string()
        };
        Self {
            id: id_str,
            name: name.into(),
            icon,
            max_concurrent: 3,
            max_retries: 3,
            speed_limit_bps: 0,
            schedule_mode: "none".to_string(),
            schedule_start: "02:00".to_string(),
            schedule_stop: "07:00".to_string(),
            post_action: "none".to_string(),
            is_active: false,
            task_ids: Vec::new(),
        }
    }
}
