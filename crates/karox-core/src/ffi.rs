use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use tokio::runtime::Runtime;

use crate::domain::{CoreSettings, DownloadQueue, DownloadTask, StagingMode, TaskKind, TaskStatus};
use crate::queue::scheduler::now_ms;
use crate::queue::QueueScheduler;

struct CoreContext {
    runtime: Runtime,
    scheduler: Arc<QueueScheduler>,
}

static CONTEXT: OnceLock<Mutex<Option<CoreContext>>> = OnceLock::new();

fn get_context() -> &'static Mutex<Option<CoreContext>> {
    CONTEXT.get_or_init(|| Mutex::new(None))
}

fn cstr_to_string(ptr: *const c_char) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    unsafe { CStr::from_ptr(ptr) }
        .to_str()
        .ok()
        .map(|s| s.to_string())
}

fn to_c_json<T: serde::Serialize>(val: &T) -> *mut c_char {
    match serde_json::to_string(val) {
        Ok(json) => CString::new(json)
            .map(|c| c.into_raw())
            .unwrap_or(std::ptr::null_mut()),
        Err(_) => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "C" fn karox_core_init() -> i32 {
    karox_core_init_with_dir(std::ptr::null())
}

#[no_mangle]
pub extern "C" fn karox_core_init_with_dir(data_dir_ptr: *const c_char) -> i32 {
    let mut lock = get_context().lock().unwrap();
    if lock.is_some() {
        return 0;
    }

    let rt = match Runtime::new() {
        Ok(r) => r,
        Err(_) => return -1,
    };

    let state_dir = cstr_to_string(data_dir_ptr)
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from);
    let scheduler = Arc::new(QueueScheduler::with_state_dir(state_dir));

    *lock = Some(CoreContext {
        runtime: rt,
        scheduler,
    });

    0
}

#[no_mangle]
pub extern "C" fn karox_core_get_snapshot() -> *mut c_char {
    let lock = get_context().lock().unwrap();
    let Some(ctx) = lock.as_ref() else {
        return std::ptr::null_mut();
    };
    let snapshot = ctx.runtime.block_on(ctx.scheduler.snapshot());
    to_c_json(&snapshot)
}

#[no_mangle]
pub extern "C" fn karox_core_add_task(json_ptr: *const c_char) -> *mut c_char {
    let Some(json_slice) = cstr_to_string(json_ptr) else {
        return std::ptr::null_mut();
    };

    #[derive(serde::Deserialize)]
    struct AddTaskInput {
        uris: Vec<String>,
        name: Option<String>,
        save_dir: Option<String>,
        queue_id: Option<String>,
        start: Option<bool>,
        total_bytes: Option<u64>,
        description: Option<String>,
        staging_mode: Option<StagingMode>,
    }

    let input: AddTaskInput = match serde_json::from_str(&json_slice) {
        Ok(v) => v,
        Err(_) => return std::ptr::null_mut(),
    };

    let lock = get_context().lock().unwrap();
    let Some(ctx) = lock.as_ref() else {
        return std::ptr::null_mut();
    };

    let settings = ctx.runtime.block_on(ctx.scheduler.get_settings());

    let name = input
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            input
                .uris
                .first()
                .and_then(|u| u.split('?').next())
                .and_then(|u| u.rsplit('/').next())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("download.bin")
                .to_string()
        });

    let auto_start = input.start.unwrap_or(true);
    let status = if auto_start {
        TaskStatus::Downloading
    } else {
        TaskStatus::Queued
    };

    let now = now_ms();
    let task_id = uuid::Uuid::new_v4().to_string();
    let save_dir = input
        .save_dir
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| settings.default_save_dir.clone());
    let staging_mode = input.staging_mode.unwrap_or(settings.download_staging_mode);

    let task = DownloadTask {
        id: task_id.clone(),
        name,
        status,
        kind: TaskKind::Direct,
        total_bytes: input.total_bytes.unwrap_or(0),
        downloaded_bytes: 0,
        download_speed: 0,
        connections: if auto_start { settings.connections_per_file } else { 0 },
        save_dir,
        disk_path: None,
        final_path: None,
        uris: input.uris,
        queue_id: input.queue_id.or_else(|| Some("main".into())),
        error_message: None,
        can_resume: false,
        segment_progress: vec![0.0; 8],
        staging_mode,
        description: input.description,
        created_at: now,
        updated_at: now,
        completed_at: None,
    };

    let task_clone = task.clone();
    ctx.runtime.block_on(async {
        ctx.scheduler.add_task(task_clone).await;
        if auto_start {
            ctx.scheduler.spawn_task_worker(task_id).await;
        }
    });

    to_c_json(&task)
}

#[no_mangle]
pub extern "C" fn karox_core_get_tasks() -> *mut c_char {
    let lock = get_context().lock().unwrap();
    let tasks = if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(ctx.scheduler.list_tasks())
    } else {
        Vec::new()
    };
    to_c_json(&tasks)
}

#[no_mangle]
pub extern "C" fn karox_core_pause_task(id_ptr: *const c_char) -> i32 {
    let Some(id) = cstr_to_string(id_ptr) else {
        return -1;
    };
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(ctx.scheduler.pause_task(&id));
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_resume_task(id_ptr: *const c_char) -> i32 {
    let Some(id) = cstr_to_string(id_ptr) else {
        return -1;
    };
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(ctx.scheduler.resume_task(&id));
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_pause_all() -> i32 {
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(ctx.scheduler.pause_all_tasks());
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_remove_task(id_ptr: *const c_char, delete_files: i32) -> i32 {
    let Some(id) = cstr_to_string(id_ptr) else {
        return -1;
    };
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime
            .block_on(ctx.scheduler.remove_task(&id, delete_files != 0));
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_delete_all_completed() -> i32 {
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(ctx.scheduler.delete_all_completed()) as i32
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_start_queue(queue_id_ptr: *const c_char) -> i32 {
    let Some(qid) = cstr_to_string(queue_id_ptr) else {
        return -1;
    };
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime
            .block_on(ctx.scheduler.start_queue_and_spawn(&qid));
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_pause_queue(queue_id_ptr: *const c_char) -> i32 {
    let Some(qid) = cstr_to_string(queue_id_ptr) else {
        return -1;
    };
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(ctx.scheduler.pause_queue(&qid));
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_start_all_queues() -> i32 {
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(ctx.scheduler.start_all_queues());
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_pause_all_queues() -> i32 {
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        ctx.runtime.block_on(ctx.scheduler.pause_all_queues());
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_create_queue(json_ptr: *const c_char) -> *mut c_char {
    let Some(raw) = cstr_to_string(json_ptr) else {
        return std::ptr::null_mut();
    };
    #[derive(serde::Deserialize)]
    struct CreateQueueInput {
        name: String,
        icon: Option<String>,
        max_concurrent: Option<usize>,
    }
    let input: CreateQueueInput = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return std::ptr::null_mut(),
    };
    let lock = get_context().lock().unwrap();
    let Some(ctx) = lock.as_ref() else {
        return std::ptr::null_mut();
    };
    let created = ctx
        .runtime
        .block_on(ctx.scheduler.create_queue(input.name, input.icon, input.max_concurrent));
    to_c_json(&created)
}

#[no_mangle]
pub extern "C" fn karox_core_update_queue(json_ptr: *const c_char) -> i32 {
    let Some(raw) = cstr_to_string(json_ptr) else {
        return -1;
    };
    let queue: DownloadQueue = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return -1,
    };
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        if ctx.runtime.block_on(ctx.scheduler.update_queue(queue)) {
            0
        } else {
            -1
        }
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_delete_queue(queue_id_ptr: *const c_char) -> i32 {
    let Some(qid) = cstr_to_string(queue_id_ptr) else {
        return -1;
    };
    let lock = get_context().lock().unwrap();
    if let Some(ctx) = lock.as_ref() {
        if ctx.runtime.block_on(ctx.scheduler.delete_queue(&qid)) {
            0
        } else {
            -1
        }
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn karox_core_update_settings(json_ptr: *const c_char) -> *mut c_char {
    let Some(raw) = cstr_to_string(json_ptr) else {
        return std::ptr::null_mut();
    };
    let next: CoreSettings = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return std::ptr::null_mut(),
    };
    let lock = get_context().lock().unwrap();
    let Some(ctx) = lock.as_ref() else {
        return std::ptr::null_mut();
    };
    let saved = ctx.runtime.block_on(ctx.scheduler.update_settings(next));
    to_c_json(&saved)
}

#[no_mangle]
pub extern "C" fn karox_core_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        unsafe {
            let _ = CString::from_raw(ptr);
        }
    }
}
