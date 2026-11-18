use std::collections::HashMap;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tokio::sync::{watch, RwLock};

use crate::domain::{CoreSettings, DownloadQueue, DownloadTask, TaskStatus};
use crate::engine::{resolve_staging_dir, run_http_download};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreSnapshot {
    pub tasks: Vec<DownloadTask>,
    pub queues: Vec<DownloadQueue>,
    pub settings: CoreSettings,
    pub total_download_speed: u64,
    pub active_count: usize,
    pub waiting_count: usize,
    pub completed_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct PersistedState {
    tasks: Vec<DownloadTask>,
    queues: Vec<DownloadQueue>,
    settings: CoreSettings,
}

pub struct QueueScheduler {
    queues: Arc<RwLock<Vec<DownloadQueue>>>,
    tasks: Arc<RwLock<HashMap<String, DownloadTask>>>,
    settings: Arc<RwLock<CoreSettings>>,
    cancel_handles: Arc<RwLock<HashMap<String, watch::Sender<bool>>>>,
    state_path: Option<PathBuf>,
}

impl Default for QueueScheduler {
    fn default() -> Self {
        Self::new()
    }
}

impl QueueScheduler {
    pub fn new() -> Self {
        Self::with_state_dir(None)
    }

    pub fn with_state_dir(state_dir: Option<PathBuf>) -> Self {
        let state_path = state_dir.map(|d| d.join("karox_state.json"));
        let mut initial_queues = vec![
            DownloadQueue::new("main", "Main queue"),
            DownloadQueue::new("sync", "Sync"),
        ];
        let mut initial_tasks = HashMap::new();
        let mut initial_settings = CoreSettings::default();

        if let Some(ref path) = state_path {
            if let Ok(raw) = std::fs::read_to_string(path) {
                if let Ok(persisted) = serde_json::from_str::<PersistedState>(&raw) {
                    if !persisted.queues.is_empty() {
                        initial_queues = persisted.queues;
                    }
                    initial_settings = persisted.settings;
                    for mut task in persisted.tasks {
                        if task.status == TaskStatus::Downloading
                            || task.status == TaskStatus::Finalizing
                        {
                            task.status = TaskStatus::Paused;
                            task.download_speed = 0;
                        }
                        initial_tasks.insert(task.id.clone(), task);
                    }
                }
            }
        }

        Self {
            queues: Arc::new(RwLock::new(initial_queues)),
            tasks: Arc::new(RwLock::new(initial_tasks)),
            settings: Arc::new(RwLock::new(initial_settings)),
            cancel_handles: Arc::new(RwLock::new(HashMap::new())),
            state_path,
        }
    }

    async fn persist(&self) {
        let Some(ref path) = self.state_path else {
            return;
        };
        let state = PersistedState {
            tasks: self.list_tasks().await,
            queues: self.queues.read().await.clone(),
            settings: self.settings.read().await.clone(),
        };
        if let Some(parent) = path.parent() {
            let _ = tokio::fs::create_dir_all(parent).await;
        }
        if let Ok(json) = serde_json::to_string_pretty(&state) {
            let _ = tokio::fs::write(path, json).await;
        }
    }

    pub async fn get_settings(&self) -> CoreSettings {
        self.settings.read().await.clone()
    }

    pub async fn update_settings(&self, next: CoreSettings) -> CoreSettings {
        {
            let mut lock = self.settings.write().await;
            *lock = next.clone();
        }
        self.persist().await;
        next
    }

    pub async fn add_task(&self, mut task: DownloadTask) {
        let queue_id = task.queue_id.clone().unwrap_or_else(|| "main".to_string());
        task.queue_id = Some(queue_id.clone());

        {
            let mut queues = self.queues.write().await;
            if let Some(queue) = queues.iter_mut().find(|q| q.id == queue_id) {
                if !queue.task_ids.contains(&task.id) {
                    queue.task_ids.push(task.id.clone());
                }
            } else if let Some(main) = queues.iter_mut().find(|q| q.id == "main") {
                task.queue_id = Some("main".to_string());
                if !main.task_ids.contains(&task.id) {
                    main.task_ids.push(task.id.clone());
                }
            }
        }

        {
            let mut tasks = self.tasks.write().await;
            tasks.insert(task.id.clone(), task);
        }
        self.persist().await;
    }

    pub async fn spawn_task_worker(self: &Arc<Self>, task_id: String) {
        let Some(task) = self.get_task(&task_id).await else {
            return;
        };
        if task.status == TaskStatus::Completed {
            return;
        }

        // Cancel any previous worker for this task
        {
            let mut handles = self.cancel_handles.write().await;
            if let Some(prev) = handles.remove(&task_id) {
                let _ = prev.send(true);
            }
        }

        let (tx, rx) = watch::channel(false);
        {
            let mut handles = self.cancel_handles.write().await;
            handles.insert(task_id.clone(), tx);
        }

        let settings = self.get_settings().await;
        let sched = Arc::clone(self);
        let tid = task_id.clone();

        tokio::spawn(async move {
            let sched_progress = Arc::clone(&sched);
            let tid_progress = tid.clone();
            run_http_download(
                task,
                settings.temp_download_dir,
                settings.connections_per_file,
                rx,
                move |update| {
                    let sched_inner = Arc::clone(&sched_progress);
                    let tid_inner = tid_progress.clone();
                    tokio::spawn(async move {
                        let completed = update.status == TaskStatus::Completed;
                        let terminal = completed || update.status == TaskStatus::Error;
                        {
                            let mut tasks = sched_inner.tasks.write().await;
                            if let Some(existing) = tasks.get_mut(&tid_inner) {
                                // Do not overwrite an explicit user pause with an in-flight tick
                                if existing.status == TaskStatus::Paused && !terminal {
                                    return;
                                }
                                existing.total_bytes = update.total_bytes;
                                existing.downloaded_bytes = update.downloaded_bytes;
                                existing.download_speed = update.download_speed;
                                existing.connections = update.connections;
                                existing.can_resume = update.can_resume;
                                existing.segment_progress = update.segment_progress;
                                existing.disk_path = update.disk_path;
                                existing.final_path = update.final_path;
                                existing.status = update.status;
                                existing.error_message = update.error_message;
                                existing.updated_at = now_ms();
                                if completed {
                                    existing.completed_at = Some(existing.updated_at);
                                }
                            }
                        }
                        if terminal {
                            sched_inner.cancel_handles.write().await.remove(&tid_inner);
                            sched_inner.persist().await;
                            sched_inner.schedule_next_waiting().await;
                        }
                    });
                },
            )
            .await;
            sched.cancel_handles.write().await.remove(&tid);
        });
    }

    pub fn schedule_next_waiting(
        self: &Arc<Self>,
    ) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
        Box::pin(async move {
            let to_start: Vec<String> = {
                let queues = self.queues.read().await;
                let mut tasks = self.tasks.write().await;
                let mut started = Vec::new();
                for queue in queues.iter().filter(|q| q.is_active) {
                    let mut active = queue
                        .task_ids
                        .iter()
                        .filter(|id| {
                            tasks
                                .get(*id)
                                .map(|t| t.status == TaskStatus::Downloading)
                                .unwrap_or(false)
                        })
                        .count();
                    for tid in &queue.task_ids {
                        if active >= queue.max_concurrent {
                            break;
                        }
                        if let Some(task) = tasks.get_mut(tid) {
                            if task.status == TaskStatus::Queued {
                                task.status = TaskStatus::Downloading;
                                task.updated_at = now_ms();
                                started.push(tid.clone());
                                active += 1;
                            }
                        }
                    }
                }
                started
            };

            for tid in to_start {
                self.spawn_task_worker(tid).await;
            }
        })
    }

    pub async fn pause_task(&self, task_id: &str) {
        if let Some(tx) = self.cancel_handles.write().await.remove(task_id) {
            let _ = tx.send(true);
        }
        {
            let mut tasks = self.tasks.write().await;
            if let Some(task) = tasks.get_mut(task_id) {
                if task.status != TaskStatus::Completed {
                    task.status = TaskStatus::Paused;
                    task.download_speed = 0;
                    task.connections = 0;
                    task.updated_at = now_ms();
                }
            }
        }
        self.persist().await;
    }

    pub async fn resume_task(self: &Arc<Self>, task_id: &str) {
        let should_spawn = {
            let mut tasks = self.tasks.write().await;
            if let Some(task) = tasks.get_mut(task_id) {
                if task.status != TaskStatus::Completed {
                    task.status = TaskStatus::Downloading;
                    task.error_message = None;
                    task.updated_at = now_ms();
                    true
                } else {
                    false
                }
            } else {
                false
            }
        };
        if should_spawn {
            self.persist().await;
            self.spawn_task_worker(task_id.to_string()).await;
        }
    }

    pub async fn pause_all_tasks(&self) {
        let active_ids: Vec<String> = {
            let tasks = self.tasks.read().await;
            tasks
                .values()
                .filter(|t| t.status == TaskStatus::Downloading)
                .map(|t| t.id.clone())
                .collect()
        };
        for id in active_ids {
            self.pause_task(&id).await;
        }
        {
            let mut queues = self.queues.write().await;
            for queue in queues.iter_mut() {
                queue.is_active = false;
            }
        }
        self.persist().await;
    }

    pub async fn remove_task(&self, task_id: &str, delete_files: bool) {
        if let Some(tx) = self.cancel_handles.write().await.remove(task_id) {
            let _ = tx.send(true);
        }
        let removed = self.tasks.write().await.remove(task_id);
        {
            let mut queues = self.queues.write().await;
            for queue in queues.iter_mut() {
                queue.task_ids.retain(|id| id != task_id);
            }
        }

        if delete_files {
            if let Some(task) = removed {
                let settings = self.get_settings().await;
                if let Some(ref disk_path) = task.disk_path {
                    let p = Path::new(disk_path);
                    if p.is_dir() {
                        let _ = tokio::fs::remove_dir_all(p).await;
                    } else if p.exists() {
                        let _ = tokio::fs::remove_file(p).await;
                    }
                }
                if let Some(ref final_path) = task.final_path {
                    let p = Path::new(final_path);
                    if p.exists() {
                        let _ = tokio::fs::remove_file(p).await;
                    }
                }
                let staging = resolve_staging_dir(&task.id, &task.save_dir, &settings.temp_download_dir);
                if staging.exists() {
                    let _ = tokio::fs::remove_dir_all(staging).await;
                }
            }
        }

        self.persist().await;
    }

    /// Removes all completed tasks from all queues without touching disk files.
    pub async fn delete_all_completed(&self) -> usize {
        let completed_ids: Vec<String> = {
            let tasks = self.tasks.read().await;
            tasks
                .values()
                .filter(|t| t.status == TaskStatus::Completed)
                .map(|t| t.id.clone())
                .collect()
        };
        if completed_ids.is_empty() {
            return 0;
        }
        {
            let mut tasks = self.tasks.write().await;
            for id in &completed_ids {
                tasks.remove(id);
            }
        }
        {
            let mut queues = self.queues.write().await;
            for queue in queues.iter_mut() {
                queue.task_ids.retain(|id| !completed_ids.contains(id));
            }
        }
        self.persist().await;
        completed_ids.len()
    }

    pub async fn get_task(&self, task_id: &str) -> Option<DownloadTask> {
        self.tasks.read().await.get(task_id).cloned()
    }

    pub async fn list_tasks(&self) -> Vec<DownloadTask> {
        let mut list: Vec<DownloadTask> = self.tasks.read().await.values().cloned().collect();
        list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        list
    }

    pub async fn list_queues(&self) -> Vec<DownloadQueue> {
        self.queues.read().await.clone()
    }

    pub async fn create_queue(&self, name: String, icon: Option<String>, max_concurrent: Option<usize>) -> DownloadQueue {
        let id = format!("q-{}", &uuid::Uuid::new_v4().to_string()[..8]);
        let mut q = DownloadQueue::new(id, name);
        if let Some(ic) = icon {
            q.icon = ic;
        }
        if let Some(mc) = max_concurrent {
            q.max_concurrent = mc.clamp(1, 16);
        }
        self.queues.write().await.push(q.clone());
        self.persist().await;
        q
    }

    pub async fn update_queue(&self, updated: DownloadQueue) -> bool {
        let mut queues = self.queues.write().await;
        if let Some(existing) = queues.iter_mut().find(|q| q.id == updated.id) {
            existing.name = updated.name;
            existing.icon = updated.icon;
            existing.max_concurrent = updated.max_concurrent.clamp(1, 16);
            existing.max_retries = updated.max_retries;
            existing.speed_limit_bps = updated.speed_limit_bps;
            existing.schedule_mode = updated.schedule_mode;
            existing.schedule_start = updated.schedule_start;
            existing.schedule_stop = updated.schedule_stop;
            existing.post_action = updated.post_action;
            drop(queues);
            self.persist().await;
            true
        } else {
            false
        }
    }

    pub async fn delete_queue(&self, queue_id: &str) -> bool {
        if queue_id == "main" {
            return false;
        }
        let mut queues = self.queues.write().await;
        let before = queues.len();
        queues.retain(|q| q.id != queue_id);
        let removed = queues.len() < before;
        drop(queues);
        if removed {
            let mut tasks = self.tasks.write().await;
            for task in tasks.values_mut() {
                if task.queue_id.as_deref() == Some(queue_id) {
                    task.queue_id = Some("main".to_string());
                }
            }
            drop(tasks);
            self.persist().await;
        }
        removed
    }

    pub async fn start_queue(&self, queue_id: &str) -> Vec<String> {
        let mut queues = self.queues.write().await;
        let mut tasks = self.tasks.write().await;
        let mut started = Vec::new();

        if let Some(queue) = queues.iter_mut().find(|q| q.id == queue_id) {
            queue.is_active = true;
            let mut active_count = queue
                .task_ids
                .iter()
                .filter(|tid| {
                    tasks
                        .get(*tid)
                        .map(|t| t.status == TaskStatus::Downloading)
                        .unwrap_or(false)
                })
                .count();

            for tid in &queue.task_ids {
                if active_count >= queue.max_concurrent {
                    break;
                }
                if let Some(task) = tasks.get_mut(tid) {
                    if task.status == TaskStatus::Queued || task.status == TaskStatus::Paused {
                        task.status = TaskStatus::Downloading;
                        task.updated_at = now_ms();
                        started.push(tid.clone());
                        active_count += 1;
                    }
                }
            }
        }
        drop(tasks);
        drop(queues);
        self.persist().await;
        started
    }

    pub async fn start_queue_and_spawn(self: &Arc<Self>, queue_id: &str) -> Vec<String> {
        let started = self.start_queue(queue_id).await;
        for tid in &started {
            self.spawn_task_worker(tid.clone()).await;
        }
        started
    }

    pub async fn pause_queue(&self, queue_id: &str) -> Vec<String> {
        let mut paused = Vec::new();
        {
            let mut queues = self.queues.write().await;
            let mut tasks = self.tasks.write().await;
            if let Some(queue) = queues.iter_mut().find(|q| q.id == queue_id) {
                queue.is_active = false;
                for tid in &queue.task_ids {
                    if let Some(task) = tasks.get_mut(tid) {
                        if task.status == TaskStatus::Downloading {
                            task.status = TaskStatus::Paused;
                            task.download_speed = 0;
                            task.connections = 0;
                            task.updated_at = now_ms();
                            paused.push(tid.clone());
                        }
                    }
                }
            }
        }
        for tid in &paused {
            if let Some(tx) = self.cancel_handles.write().await.remove(tid) {
                let _ = tx.send(true);
            }
        }
        self.persist().await;
        paused
    }

    pub async fn start_all_queues(self: &Arc<Self>) -> Vec<String> {
        let ids: Vec<String> = self.queues.read().await.iter().map(|q| q.id.clone()).collect();
        let mut all_started = Vec::new();
        for id in ids {
            all_started.extend(self.start_queue_and_spawn(&id).await);
        }
        all_started
    }

    pub async fn pause_all_queues(&self) -> Vec<String> {
        let ids: Vec<String> = self.queues.read().await.iter().map(|q| q.id.clone()).collect();
        let mut all_paused = Vec::new();
        for id in ids {
            all_paused.extend(self.pause_queue(&id).await);
        }
        all_paused
    }

    pub async fn snapshot(&self) -> CoreSnapshot {
        let tasks = self.list_tasks().await;
        let queues = self.list_queues().await;
        let settings = self.get_settings().await;
        let total_download_speed: u64 = tasks
            .iter()
            .filter(|t| t.status == TaskStatus::Downloading)
            .map(|t| t.download_speed)
            .sum();
        let active_count = tasks
            .iter()
            .filter(|t| t.status == TaskStatus::Downloading)
            .count();
        let waiting_count = tasks
            .iter()
            .filter(|t| t.status == TaskStatus::Queued || t.status == TaskStatus::Paused)
            .count();
        let completed_count = tasks
            .iter()
            .filter(|t| t.status == TaskStatus::Completed)
            .count();

        CoreSnapshot {
            tasks,
            queues,
            settings,
            total_download_speed,
            active_count,
            waiting_count,
            completed_count,
        }
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{StagingMode, TaskKind};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn make_test_task(id: &str, status: TaskStatus) -> DownloadTask {
        DownloadTask {
            id: id.to_string(),
            name: format!("file-{id}.iso"),
            status,
            kind: TaskKind::Direct,
            total_bytes: 1024 * 1024,
            downloaded_bytes: 0,
            download_speed: 0,
            connections: 8,
            save_dir: "C:\\Downloads".to_string(),
            disk_path: None,
            final_path: None,
            uris: vec![format!("https://example.com/{id}.iso")],
            queue_id: Some("main".to_string()),
            error_message: None,
            can_resume: true,
            segment_progress: vec![0.0; 8],
            staging_mode: StagingMode::Direct,
            description: None,
            created_at: 1000,
            updated_at: 1000,
            completed_at: None,
        }
    }

    #[tokio::test]
    async fn test_scheduler_lifecycle_and_delete_all_completed() {
        let scheduler = QueueScheduler::new();

        scheduler.add_task(make_test_task("t1", TaskStatus::Queued)).await;
        scheduler.add_task(make_test_task("t2", TaskStatus::Completed)).await;

        let started = scheduler.start_queue("main").await;
        assert_eq!(started, vec!["t1"]);

        let paused = scheduler.pause_queue("main").await;
        assert_eq!(paused, vec!["t1"]);

        let cleared = scheduler.delete_all_completed().await;
        assert_eq!(cleared, 1);
        assert!(scheduler.get_task("t2").await.is_none());
        assert!(scheduler.get_task("t1").await.is_some());
    }

    #[tokio::test]
    async fn test_real_segmented_download_data_staging_and_cleanup() {
        let payload: Vec<u8> = (0..(256 * 1024)).map(|i| (i % 251) as u8).collect();
        let payload_arc = Arc::new(payload.clone());

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server_payload = payload_arc.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let data = server_payload.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let Ok(n) = socket.read(&mut buf).await else {
                        return;
                    };
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let first_line = req.lines().next().unwrap_or("");
                    if first_line.starts_with("HEAD ") {
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
                            data.len()
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                    } else if let Some(range_line) = req
                        .lines()
                        .find(|l| l.to_ascii_lowercase().starts_with("range:"))
                    {
                        let spec = range_line.split('=').nth(1).unwrap_or("0-0").trim();
                        let mut parts = spec.split('-');
                        let start: usize = parts.next().unwrap_or("0").parse().unwrap_or(0);
                        let end: usize = parts
                            .next()
                            .and_then(|s| s.parse().ok())
                            .unwrap_or(data.len() - 1)
                            .min(data.len() - 1);
                        let slice = &data[start..=end];
                        let header = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
                            slice.len(),
                            start,
                            end,
                            data.len()
                        );
                        let _ = socket.write_all(header.as_bytes()).await;
                        let _ = socket.write_all(slice).await;
                    } else {
                        let header = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
                            data.len()
                        );
                        let _ = socket.write_all(header.as_bytes()).await;
                        let _ = socket.write_all(&data).await;
                    }
                });
            }
        });

        let tmp = tempfile::tempdir().unwrap();
        let save_dir = tmp.path().join("Downloads");
        let scheduler = Arc::new(QueueScheduler::with_state_dir(Some(tmp.path().to_path_buf())));

        let mut task = make_test_task("idm-task-1", TaskStatus::Downloading);
        task.name = "bundle.bin".to_string();
        task.save_dir = save_dir.to_string_lossy().to_string();
        task.uris = vec![format!("http://{addr}/bundle.bin")];
        task.staging_mode = StagingMode::TempFolder;
        task.total_bytes = 0;

        scheduler.add_task(task).await;
        scheduler.spawn_task_worker("idm-task-1".to_string()).await;

        // Wait up to 5 seconds for completion
        for _ in 0..100 {
            if let Some(t) = scheduler.get_task("idm-task-1").await {
                if t.status == TaskStatus::Completed || t.status == TaskStatus::Error {
                    break;
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }

        let done = scheduler.get_task("idm-task-1").await.unwrap();
        assert_eq!(done.status, TaskStatus::Completed, "err={:?}", done.error_message);

        let final_file = save_dir.join("bundle.bin");
        assert!(final_file.exists());
        assert_eq!(std::fs::read(&final_file).unwrap(), payload);

        // Verify per-task Download Data subfolder was cleaned up
        let staging_dir = resolve_staging_dir("idm-task-1", &save_dir.to_string_lossy(), "");
        assert!(!staging_dir.exists(), "staging dir should be deleted after finalize");
    }
}
