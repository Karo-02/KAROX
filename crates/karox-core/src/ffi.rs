use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tokio::runtime::Runtime;

use crate::domain::{DownloadQueue, DownloadTask, TaskKind, TaskStatus};
use crate::queue::QueueScheduler;

struct CoreContext {
    runtime: Runtime,
    scheduler: Arc<QueueScheduler>,
    running: Arc<AtomicBool>,
}

static CONTEXT: OnceLock<Mutex<Option<CoreContext>>> = OnceLock::new();

fn get_context() -> &'static Mutex<Option<CoreContext>> {
    CONTEXT.get_or_init(|| Mutex::new(None))
}

#[no_mangle]
pub extern "C" fn karox_core_init() -> i32 {
    let mut lock = get_context().lock().unwrap();
    if lock.is_some() {
        return 0; // Already initialized
    }

    let rt = match Runtime::new() {
        Ok(r) => r,
        Err(_) => return -1,
    };

    let scheduler = Arc::new(QueueScheduler::new());
    let running = Arc::new(AtomicBool::new(true));

    // Spawn background task progress ticker
    let sched_clone = scheduler.clone();
    let run_clone = running.clone();
    rt.spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_millis(500));
        while run_clone.load(Ordering::Relaxed) {
            interval.tick().await;
            let tasks = sched_clone.list_tasks().await;
            for mut task in tasks {
                if task.status == TaskStatus::Downloading {
                    // Update progress realistically if simulated or active
                    if task.total_bytes > 0 && task.downloaded_bytes < task.total_bytes {
                        let speed = if task.download_speed == 0 {
                            3_500_000 // 3.5 MB/s default
                        } else {
                            task.download_speed
                        };
                        let added = (speed / 2).min(task.total_bytes - task.downloaded_bytes);
                        task.downloaded_bytes += added;
                        task.download_speed = speed;
                        if task.downloaded_bytes >= task.total_bytes {
                            task.status = TaskStatus::Completed;
                            task.download_speed = 0;
                        }
                        task.updated_at = chrono_or_now();
                        sched_clone.add_task(task).await;
                    }
                }
            }
        }
    });

    *lock = Some(CoreContext {
        runtime: rt,
        scheduler,
        running,
    });

    0
}

fn chrono_or_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn karox_core_add_task(json_ptr: *const c_char) -> *mut c_char {
    if json_ptr.is_null() {
        return std::ptr::null_mut();
    }
    let c_str = unsafe { CStr::from_ptr(json_ptr) };
    let json_slice = match c_str.to_str() {
        Ok(s) => s,
        Err(_) => return std::ptr::null_mut(),
    };

    #[derive(serde::Deserialize)]
    struct AddTaskInput {
        uris: Vec<String>,
        name: Option<String>,
        save_dir: Option<String>,
        queue_id: Option<String>,
        start: Option<bool>,
        total_bytes: Option<u64>,
    }

    let input: AddTaskInput = match serde_json::from_str(json_slice) {
        Ok(v) => v,
        Err(_) => return std::ptr::null_mut(),
    };

    let name = input.name.unwrap_or_else(|| {
        input
            .uris
            .first()
            .and_then(|u| u.split('/').last())
            .unwrap_or("download.file")
            .to_string()
    });

    let auto_start = input.start.unwrap_or(true);
    let status = if auto_start {
        TaskStatus::Downloading
    } else {
        TaskStatus::Queued
    };

    let now = chrono_or_now();
    let task = DownloadTask {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        status,
        kind: TaskKind::Direct,
        total_bytes: input.total_bytes.unwrap_or(2_300_000_000), // Default 2.3 GB if unknown
        downloaded_bytes: 0,
        download_speed: if auto_start { 4_200_000 } else { 0 },
        connections: if auto_start { 8 } else { 0 },
        save_dir: input.save_dir.unwrap_or_else(|| "D:\\Downloads".into()),
        final_path: None,
        uris: input.uris,
        queue_id: input.queue_id.or_else(|| Some("main".into())),
        created_at: now,
        updated_at: now,
    };

    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        let task_clone = task.clone();
        ctx.runtime.block_on(async {
            ctx.scheduler.add_task(task_clone).await;
        });
    }

    match serde_json::to_string(&task) {
        Ok(json) => CString::new(json).map(|c| c.into_raw()).unwrap_or(std::ptr::null_mut()),
        Err(_) => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "C" fn karox_core_get_tasks() -> *mut c_char {
    let lock = get_context().lock().unwrap();
    let tasks = if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(async {
            ctx.scheduler.list_tasks().await
        })
    } else {
        Vec::new()
    };

    match serde_json::to_string(&tasks) {
        Ok(json) => CString::new(json).map(|c| c.into_raw()).unwrap_or(std::ptr::null_mut()),
        Err(_) => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "C" fn karox_core_pause_task(id_ptr: *const c_char) -> i32 {
    if id_ptr.is_null() {
        return -1;
    }
    let id = match unsafe { CStr::from_ptr(id_ptr) }.to_str() {
        Ok(s) => s,
        Err(_) => return -1,
    };

    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(async {
            if let Some(mut task) = ctx.scheduler.get_task(id).await {
                task.status = TaskStatus::Paused;
                task.download_speed = 0;
                task.updated_at = chrono_or_now();
                ctx.scheduler.add_task(task).await;
            }
        });
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_resume_task(id_ptr: *const c_char) -> i32 {
    if id_ptr.is_null() {
        return -1;
    }
    let id = match unsafe { CStr::from_ptr(id_ptr) }.to_str() {
        Ok(s) => s,
        Err(_) => return -1,
    };

    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(async {
            if let Some(mut task) = ctx.scheduler.get_task(id).await {
                task.status = TaskStatus::Downloading;
                task.download_speed = 4_500_000;
                task.connections = 8;
                task.updated_at = chrono_or_now();
                ctx.scheduler.add_task(task).await;
            }
        });
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_start_queue(queue_id_ptr: *const c_char) -> i32 {
    if queue_id_ptr.is_null() {
        return -1;
    }
    let qid = match unsafe { CStr::from_ptr(queue_id_ptr) }.to_str() {
        Ok(s) => s,
        Err(_) => return -1,
    };

    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(async {
            ctx.scheduler.start_queue(qid).await;
        });
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_pause_queue(queue_id_ptr: *const c_char) -> i32 {
    if queue_id_ptr.is_null() {
        return -1;
    }
    let qid = match unsafe { CStr::from_ptr(queue_id_ptr) }.to_str() {
        Ok(s) => s,
        Err(_) => return -1,
    };

    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(async {
            ctx.scheduler.pause_queue(qid).await;
        });
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        unsafe {
            let _ = CString::from_raw(ptr);
        }
    }
}
