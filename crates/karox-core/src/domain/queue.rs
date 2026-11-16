use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadQueue {
    pub id: String,
    pub name: String,
    pub max_concurrent: usize,
    pub is_active: bool,
    pub task_ids: Vec<String>,
}

impl DownloadQueue {
    pub fn new(id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            max_concurrent: 3,
            is_active: false,
            task_ids: Vec::new(),
        }
    }
}
