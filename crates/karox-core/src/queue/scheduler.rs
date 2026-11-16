use crate::domain::{DownloadQueue, DownloadTask, TaskStatus};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

pub struct QueueScheduler {
    queues: Arc<RwLock<HashMap<String, DownloadQueue>>>,
    tasks: Arc<RwLock<HashMap<String, DownloadTask>>>,
}

impl QueueScheduler {
    pub fn new() -> Self {
        let mut initial_queues = HashMap::new();
        initial_queues.insert(
            "main".to_string(),
            DownloadQueue::new("main", "Main Queue"),
        );

        Self {
            queues: Arc::new(RwLock::new(initial_queues)),
            tasks: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub async fn add_task(&self, task: DownloadTask) {
        let mut tasks = self.tasks.write().await;
        let queue_id = task.queue_id.clone().unwrap_or_else(|| "main".to_string());
        
        let mut queues = self.queues.write().await;
        if let Some(queue) = queues.get_mut(&queue_id) {
            if !queue.task_ids.contains(&task.id) {
                queue.task_ids.push(task.id.clone());
            }
        }

        tasks.insert(task.id.clone(), task);
    }

    pub async fn get_task(&self, task_id: &str) -> Option<DownloadTask> {
        let tasks = self.tasks.read().await;
        tasks.get(task_id).cloned()
    }

    pub async fn list_tasks(&self) -> Vec<DownloadTask> {
        let tasks = self.tasks.read().await;
        tasks.values().cloned().collect()
    }

    pub async fn start_queue(&self, queue_id: &str) -> Vec<String> {
        let mut queues = self.queues.write().await;
        let mut tasks = self.tasks.write().await;
        let mut started = Vec::new();

        if let Some(queue) = queues.get_mut(queue_id) {
            queue.is_active = true;
            let mut active_count = 0;

            for tid in &queue.task_ids {
                if let Some(task) = tasks.get_mut(tid) {
                    if task.status == TaskStatus::Downloading {
                        active_count += 1;
                    }
                }
            }

            for tid in &queue.task_ids {
                if active_count >= queue.max_concurrent {
                    break;
                }
                if let Some(task) = tasks.get_mut(tid) {
                    if task.status == TaskStatus::Queued || task.status == TaskStatus::Paused {
                        task.status = TaskStatus::Downloading;
                        started.push(tid.clone());
                        active_count += 1;
                    }
                }
            }
        }

        started
    }

    pub async fn pause_queue(&self, queue_id: &str) -> Vec<String> {
        let mut queues = self.queues.write().await;
        let mut tasks = self.tasks.write().await;
        let mut paused = Vec::new();

        if let Some(queue) = queues.get_mut(queue_id) {
            queue.is_active = false;
            for tid in &queue.task_ids {
                if let Some(task) = tasks.get_mut(tid) {
                    if task.status == TaskStatus::Downloading {
                        task.status = TaskStatus::Paused;
                        paused.push(tid.clone());
                    }
                }
            }
        }

        paused
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{TaskKind, TaskStatus};

    fn make_test_task(id: &str, status: TaskStatus) -> DownloadTask {
        DownloadTask {
            id: id.to_string(),
            name: format!("file-{}.iso", id),
            status,
            kind: TaskKind::Direct,
            total_bytes: 1024 * 1024 * 100,
            downloaded_bytes: 0,
            download_speed: 0,
            connections: 8,
            save_dir: "C:\\Downloads".to_string(),
            final_path: None,
            uris: vec![format!("https://example.com/{}.iso", id)],
            queue_id: Some("main".to_string()),
            created_at: 1000,
            updated_at: 1000,
        }
    }

    #[tokio::test]
    async fn test_scheduler_lifecycle() {
        let scheduler = QueueScheduler::new();

        let task1 = make_test_task("task-1", TaskStatus::Queued);
        let task2 = make_test_task("task-2", TaskStatus::Queued);

        scheduler.add_task(task1).await;
        scheduler.add_task(task2).await;

        let all = scheduler.list_tasks().await;
        assert_eq!(all.len(), 2);

        let started = scheduler.start_queue("main").await;
        assert_eq!(started.len(), 2);

        let t1 = scheduler.get_task("task-1").await.unwrap();
        assert_eq!(t1.status, TaskStatus::Downloading);

        let paused = scheduler.pause_queue("main").await;
        assert_eq!(paused.len(), 2);

        let t1_paused = scheduler.get_task("task-1").await.unwrap();
        assert_eq!(t1_paused.status, TaskStatus::Paused);
    }
}
