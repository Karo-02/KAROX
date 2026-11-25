use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TaskStatus {
    Queued,
    Downloading,
    Paused,
    Completed,
    Error,
    FetchingMetadata,
    Finalizing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TaskKind {
    Direct,
    Bt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum StagingMode {
    #[default]
    Direct,
    TempFolder,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadTask {
    pub id: String,
    pub name: String,
    pub status: TaskStatus,
    pub kind: TaskKind,
    pub total_bytes: u64,
    pub downloaded_bytes: u64,
    pub download_speed: u64,
    pub connections: u32,
    pub save_dir: String,
    #[serde(default)]
    pub disk_path: Option<String>,
    pub final_path: Option<String>,
    pub uris: Vec<String>,
    pub queue_id: Option<String>,
    #[serde(default)]
    pub error_message: Option<String>,
    #[serde(default)]
    pub can_resume: bool,
    #[serde(default = "default_segments")]
    pub segment_progress: Vec<f32>,
    #[serde(default)]
    pub staging_mode: StagingMode,
    #[serde(default)]
    pub description: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default)]
    pub completed_at: Option<i64>,
}

fn default_segments() -> Vec<f32> {
    vec![0.0; 8]
}

impl DownloadTask {
    pub fn progress_percent(&self) -> f64 {
        if self.status == TaskStatus::Completed {
            100.0
        } else if self.total_bytes == 0 {
            0.0
        } else {
            ((self.downloaded_bytes as f64 / self.total_bytes as f64) * 100.0).clamp(0.0, 100.0)
        }
    }
}
