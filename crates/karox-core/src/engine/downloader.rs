use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures::StreamExt;
use reqwest::header::{ACCEPT_RANGES, CONTENT_LENGTH, RANGE};
use tokio::fs::{self, OpenOptions};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{watch, RwLock};

use crate::domain::{DownloadTask, StagingMode, TaskStatus};

pub const DEFAULT_DOWNLOAD_DATA_DIR: &str = "Download Data";

pub struct DownloadProgressUpdate {
    pub total_bytes: u64,
    pub downloaded_bytes: u64,
    pub download_speed: u64,
    pub connections: u32,
    pub can_resume: bool,
    pub segment_progress: Vec<f32>,
    pub disk_path: Option<String>,
    pub final_path: Option<String>,
    pub status: TaskStatus,
    pub error_message: Option<String>,
}

pub fn resolve_staging_dir(
    task_id: &str,
    save_dir: &str,
    custom_temp_dir: &str,
) -> PathBuf {
    let trimmed = custom_temp_dir.trim();
    let root = if !trimmed.is_empty() && Path::new(trimmed).is_absolute() {
        PathBuf::from(trimmed)
    } else {
        PathBuf::from(save_dir).join(DEFAULT_DOWNLOAD_DATA_DIR)
    };
    root.join(task_id)
}

pub fn sanitize_filename(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\0'..='\x1f' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim_end_matches(['.', ' ']);
    if trimmed.is_empty() {
        "download.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn unique_final_path(save_dir: &Path, filename: &str) -> PathBuf {
    let safe = sanitize_filename(filename);
    let candidate = save_dir.join(&safe);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(&safe)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("download");
    let ext = Path::new(&safe)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    for idx in 1..=9999 {
        let next = if ext.is_empty() {
            format!("{stem} ({idx})")
        } else {
            format!("{stem} ({idx}).{ext}")
        };
        let path = save_dir.join(next);
        if !path.exists() {
            return path;
        }
    }
    save_dir.join(format!("{stem}-{}", uuid::Uuid::new_v4()))
}

async fn move_file_cross_volume(src: &Path, dst: &Path) -> anyhow::Result<()> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).await?;
    }
    match fs::rename(src, dst).await {
        Ok(()) => Ok(()),
        Err(_) => {
            fs::copy(src, dst).await?;
            let _ = fs::remove_file(src).await;
            Ok(())
        }
    }
}

struct ProbeInfo {
    total_bytes: u64,
    accept_ranges: bool,
}

async fn probe_url(client: &reqwest::Client, url: &str) -> ProbeInfo {
    if let Ok(resp) = client.head(url).send().await {
        if resp.status().is_success() {
            let total_bytes = resp
                .headers()
                .get(CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            let accept_ranges = resp
                .headers()
                .get(ACCEPT_RANGES)
                .and_then(|v| v.to_str().ok())
                .map(|v| v.to_ascii_lowercase().contains("bytes"))
                .unwrap_or(false);
            return ProbeInfo {
                total_bytes,
                accept_ranges,
            };
        }
    }
    ProbeInfo {
        total_bytes: 0,
        accept_ranges: false,
    }
}

pub async fn run_http_download<F>(
    task: DownloadTask,
    custom_temp_dir: String,
    max_connections: u32,
    mut cancel_rx: watch::Receiver<bool>,
    on_progress: F,
) where
    F: Fn(DownloadProgressUpdate) + Send + Sync + 'static,
{
    let on_progress = Arc::new(on_progress);
    let url = match task.uris.first() {
        Some(u) if !u.trim().is_empty() => u.trim().to_string(),
        _ => {
            on_progress(DownloadProgressUpdate {
                total_bytes: task.total_bytes,
                downloaded_bytes: task.downloaded_bytes,
                download_speed: 0,
                connections: 0,
                can_resume: false,
                segment_progress: task.segment_progress,
                disk_path: task.disk_path,
                final_path: task.final_path,
                status: TaskStatus::Error,
                error_message: Some("Missing download URL".to_string()),
            });
            return;
        }
    };

    let client = match reqwest::Client::builder()
        .user_agent("KAROX/1.0.1")
        .connect_timeout(Duration::from_secs(20))
        .build()
    {
        Ok(c) => c,
        Err(err) => {
            on_progress(DownloadProgressUpdate {
                total_bytes: task.total_bytes,
                downloaded_bytes: task.downloaded_bytes,
                download_speed: 0,
                connections: 0,
                can_resume: false,
                segment_progress: task.segment_progress,
                disk_path: task.disk_path,
                final_path: task.final_path,
                status: TaskStatus::Error,
                error_message: Some(format!("HTTP client error: {err}")),
            });
            return;
        }
    };

    let save_dir_path = PathBuf::from(&task.save_dir);
    if let Err(err) = fs::create_dir_all(&save_dir_path).await {
        on_progress(DownloadProgressUpdate {
            total_bytes: task.total_bytes,
            downloaded_bytes: task.downloaded_bytes,
            download_speed: 0,
            connections: 0,
            can_resume: false,
            segment_progress: task.segment_progress,
            disk_path: task.disk_path,
            final_path: task.final_path,
            status: TaskStatus::Error,
            error_message: Some(format!("Cannot create save directory: {err}")),
        });
        return;
    }

    let probe = probe_url(&client, &url).await;
    let total_bytes = if probe.total_bytes > 0 {
        probe.total_bytes
    } else {
        task.total_bytes
    };
    let can_resume = probe.accept_ranges;
    let connections = if can_resume && total_bytes >= 128 * 1024 {
        max_connections.clamp(1, 8)
    } else {
        1
    };

    let staging_dir = if task.staging_mode == StagingMode::TempFolder {
        let dir = resolve_staging_dir(&task.id, &task.save_dir, &custom_temp_dir);
        if let Err(err) = fs::create_dir_all(&dir).await {
            on_progress(DownloadProgressUpdate {
                total_bytes,
                downloaded_bytes: task.downloaded_bytes,
                download_speed: 0,
                connections: 0,
                can_resume,
                segment_progress: task.segment_progress,
                disk_path: task.disk_path,
                final_path: task.final_path,
                status: TaskStatus::Error,
                error_message: Some(format!("Cannot create Download Data folder: {err}")),
            });
            return;
        }
        Some(dir)
    } else {
        None
    };

    let safe_name = sanitize_filename(&task.name);
    let final_target = task
        .final_path
        .as_deref()
        .map(PathBuf::from)
        .unwrap_or_else(|| unique_final_path(&save_dir_path, &safe_name));

    if *cancel_rx.borrow() {
        return;
    }

    // Multi-segment IDM-style download when using TempFolder + Range support
    if let Some(ref stg_dir) = staging_dir {
        if connections > 1 && total_bytes > 0 {
            match run_segmented_temp_download(
                &client,
                &url,
                stg_dir,
                &final_target,
                total_bytes,
                connections,
                cancel_rx,
                on_progress.clone(),
            )
            .await
            {
                Ok(true) => {
                    // Completed cleanly — remove per-task temp folder inside Download Data
                    let _ = fs::remove_dir_all(stg_dir).await;
                }
                Ok(false) => {
                    // Paused/cancelled by user — keep temp parts for seamless resume
                }
                Err(err) => {
                    on_progress(DownloadProgressUpdate {
                        total_bytes,
                        downloaded_bytes: task.downloaded_bytes,
                        download_speed: 0,
                        connections: 0,
                        can_resume,
                        segment_progress: vec![0.0; 8],
                        disk_path: Some(stg_dir.to_string_lossy().to_string()),
                        final_path: Some(final_target.to_string_lossy().to_string()),
                        status: TaskStatus::Error,
                        error_message: Some(err.to_string()),
                    });
                }
            }
            return;
        }
    }

    // Single-stream (Direct mode or non-Range server) with HTTP Range resume
    let partial_path = match &staging_dir {
        Some(stg_dir) => stg_dir.join(format!("{safe_name}.karox")),
        None => save_dir_path.join(format!("{safe_name}.karox")),
    };

    match run_single_stream_download(
        &client,
        &url,
        &partial_path,
        &final_target,
        total_bytes,
        can_resume,
        &mut cancel_rx,
        on_progress.clone(),
    )
    .await
    {
        Ok(true) => {
            if let Some(stg_dir) = staging_dir {
                let _ = fs::remove_dir_all(stg_dir).await;
            }
        }
        Ok(false) => {
            // Paused by user
        }
        Err(err) => {
            on_progress(DownloadProgressUpdate {
                total_bytes,
                downloaded_bytes: task.downloaded_bytes,
                download_speed: 0,
                connections: 0,
                can_resume,
                segment_progress: vec![0.0; 8],
                disk_path: Some(partial_path.to_string_lossy().to_string()),
                final_path: Some(final_target.to_string_lossy().to_string()),
                status: TaskStatus::Error,
                error_message: Some(err.to_string()),
            });
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_segmented_temp_download<F>(
    client: &reqwest::Client,
    url: &str,
    staging_dir: &Path,
    final_target: &Path,
    total_bytes: u64,
    connections: u32,
    cancel_rx: watch::Receiver<bool>,
    on_progress: Arc<F>,
) -> anyhow::Result<bool>
where
    F: Fn(DownloadProgressUpdate) + Send + Sync + 'static,
{
    let seg_count = connections.clamp(2, 8) as usize;
    let chunk_size = total_bytes / seg_count as u64;
    let total_downloaded = Arc::new(AtomicU64::new(0));
    let seg_ratios = Arc::new(RwLock::new(vec![0.0_f32; 8]));

    // Inspect already-downloaded bytes across parts for resume
    let mut ranges = Vec::with_capacity(seg_count);
    for idx in 0..seg_count {
        let start = idx as u64 * chunk_size;
        let end = if idx == seg_count - 1 {
            total_bytes - 1
        } else {
            ((idx + 1) as u64 * chunk_size) - 1
        };
        let expected_len = end - start + 1;
        let part_path = staging_dir.join(format!("part_{idx}"));
        let existing = fs::metadata(&part_path)
            .await
            .map(|m| m.len().min(expected_len))
            .unwrap_or(0);
        total_downloaded.fetch_add(existing, Ordering::Relaxed);
        {
            let mut ratios = seg_ratios.write().await;
            ratios[idx] = (existing as f32 / expected_len.max(1) as f32).clamp(0.0, 1.0);
        }
        ranges.push((idx, start, end, existing, part_path));
    }

    // Progress reporter task (every 250ms)
    let reporter_dl = total_downloaded.clone();
    let reporter_seg = seg_ratios.clone();
    let reporter_cb = on_progress.clone();
    let mut reporter_cancel = cancel_rx.clone();
    let (done_tx, mut done_rx) = watch::channel(false);
    let stg_str = staging_dir.to_string_lossy().to_string();
    let final_str = final_target.to_string_lossy().to_string();

    let reporter = tokio::spawn(async move {
        let mut last_bytes = reporter_dl.load(Ordering::Relaxed);
        let mut last_time = Instant::now();
        let mut ticker = tokio::time::interval(Duration::from_millis(250));
        loop {
            tokio::select! {
                _ = ticker.tick() => {
                    if *reporter_cancel.borrow() || *done_rx.borrow() {
                        break;
                    }
                    let now = Instant::now();
                    let cur = reporter_dl.load(Ordering::Relaxed);
                    let elapsed = now.duration_since(last_time).as_secs_f64().max(0.05);
                    let speed = ((cur.saturating_sub(last_bytes)) as f64 / elapsed) as u64;
                    last_bytes = cur;
                    last_time = now;
                    let ratios = reporter_seg.read().await.clone();
                    reporter_cb(DownloadProgressUpdate {
                        total_bytes,
                        downloaded_bytes: cur,
                        download_speed: speed,
                        connections,
                        can_resume: true,
                        segment_progress: ratios,
                        disk_path: Some(stg_str.clone()),
                        final_path: Some(final_str.clone()),
                        status: TaskStatus::Downloading,
                        error_message: None,
                    });
                }
                _ = done_rx.changed() => break,
                _ = reporter_cancel.changed() => break,
            }
        }
    });

    // Spawn concurrent segment workers
    let mut handles = Vec::with_capacity(seg_count);
    for (idx, start, end, existing, part_path) in ranges {
        let expected_len = end - start + 1;
        if existing >= expected_len {
            continue;
        }
        let client = client.clone();
        let url = url.to_string();
        let dl_counter = total_downloaded.clone();
        let seg_ratios_clone = seg_ratios.clone();
        let cancel_worker = cancel_rx.clone();

        handles.push(tokio::spawn(async move {
            let req_start = start + existing;
            let resp = client
                .get(&url)
                .header(RANGE, format!("bytes={req_start}-{end}"))
                .send()
                .await?;
            if !resp.status().is_success() {
                anyhow::bail!("HTTP {} on segment {}", resp.status(), idx);
            }

            let mut file = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&part_path)
                .await?;

            let mut seg_done = existing;
            let mut stream = resp.bytes_stream();
            while let Some(item) = stream.next().await {
                if *cancel_worker.borrow() {
                    file.flush().await?;
                    return Ok::<bool, anyhow::Error>(false);
                }
                let chunk = item?;
                file.write_all(&chunk).await?;
                let n = chunk.len() as u64;
                seg_done += n;
                dl_counter.fetch_add(n, Ordering::Relaxed);
                if let Ok(mut ratios) = seg_ratios_clone.try_write() {
                    ratios[idx] = (seg_done as f32 / expected_len.max(1) as f32).clamp(0.0, 1.0);
                }
            }
            file.flush().await?;
            {
                let mut ratios = seg_ratios_clone.write().await;
                ratios[idx] = 1.0;
            }
            Ok(true)
        }));
    }

    let mut all_finished = true;
    for handle in handles {
        match handle.await? {
            Ok(true) => {}
            Ok(false) => {
                all_finished = false;
            }
            Err(err) => {
                let _ = done_tx.send(true);
                let _ = reporter.await;
                return Err(err);
            }
        }
    }

    let _ = done_tx.send(true);
    let _ = reporter.await;

    if !all_finished || *cancel_rx.borrow() {
        return Ok(false);
    }

    // Finalizing: stitch all part_0..part_N in order into destination file
    on_progress(DownloadProgressUpdate {
        total_bytes,
        downloaded_bytes: total_bytes,
        download_speed: 0,
        connections: 0,
        can_resume: true,
        segment_progress: vec![1.0; 8],
        disk_path: Some(staging_dir.to_string_lossy().to_string()),
        final_path: Some(final_target.to_string_lossy().to_string()),
        status: TaskStatus::Finalizing,
        error_message: None,
    });

    if let Some(parent) = final_target.parent() {
        fs::create_dir_all(parent).await?;
    }
    let temp_final = final_target.with_extension(format!(
        "{}.karox-assembling",
        final_target
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("tmp")
    ));
    let mut out = fs::File::create(&temp_final).await?;
    let mut buf = vec![0u8; 256 * 1024];
    for idx in 0..seg_count {
        let part_path = staging_dir.join(format!("part_{idx}"));
        let mut part = fs::File::open(&part_path).await?;
        loop {
            let n = part.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n]).await?;
        }
    }
    out.flush().await?;
    drop(out);

    move_file_cross_volume(&temp_final, final_target).await?;

    on_progress(DownloadProgressUpdate {
        total_bytes,
        downloaded_bytes: total_bytes,
        download_speed: 0,
        connections: 0,
        can_resume: true,
        segment_progress: vec![1.0; 8],
        disk_path: Some(final_target.to_string_lossy().to_string()),
        final_path: Some(final_target.to_string_lossy().to_string()),
        status: TaskStatus::Completed,
        error_message: None,
    });

    Ok(true)
}

#[allow(clippy::too_many_arguments)]
async fn run_single_stream_download<F>(
    client: &reqwest::Client,
    url: &str,
    partial_path: &Path,
    final_target: &Path,
    known_total: u64,
    can_resume: bool,
    cancel_rx: &mut watch::Receiver<bool>,
    on_progress: Arc<F>,
) -> anyhow::Result<bool>
where
    F: Fn(DownloadProgressUpdate) + Send + Sync + 'static,
{
    if let Some(parent) = partial_path.parent() {
        fs::create_dir_all(parent).await?;
    }

    let existing = if can_resume {
        fs::metadata(partial_path).await.map(|m| m.len()).unwrap_or(0)
    } else {
        0
    };

    let mut req = client.get(url);
    if can_resume && existing > 0 {
        req = req.header(RANGE, format!("bytes={existing}-"));
    }

    let resp = req.send().await?;
    if !resp.status().is_success() {
        anyhow::bail!("HTTP {}", resp.status());
    }

    let is_partial_resp = resp.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let start_offset = if is_partial_resp { existing } else { 0 };
    let resp_len = resp.content_length().unwrap_or(0);
    let total_bytes = if known_total > 0 {
        known_total
    } else if resp_len > 0 {
        start_offset + resp_len
    } else {
        0
    };

    let mut file = if is_partial_resp && start_offset > 0 {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(partial_path)
            .await?
    } else {
        fs::File::create(partial_path).await?
    };

    let mut downloaded = start_offset;
    let mut last_bytes = downloaded;
    let mut last_tick = Instant::now();
    let mut stream = resp.bytes_stream();

    while let Some(item) = stream.next().await {
        if *cancel_rx.borrow() {
            file.flush().await?;
            return Ok(false);
        }
        let chunk = item?;
        file.write_all(&chunk).await?;
        downloaded += chunk.len() as u64;

        let now = Instant::now();
        if now.duration_since(last_tick) >= Duration::from_millis(250) {
            let elapsed = now.duration_since(last_tick).as_secs_f64().max(0.05);
            let speed = ((downloaded.saturating_sub(last_bytes)) as f64 / elapsed) as u64;
            last_bytes = downloaded;
            last_tick = now;

            let ratio = if total_bytes > 0 {
                (downloaded as f32 / total_bytes as f32).clamp(0.0, 1.0)
            } else {
                0.25
            };
            let segs = build_linear_segments(ratio);
            on_progress(DownloadProgressUpdate {
                total_bytes,
                downloaded_bytes: downloaded,
                download_speed: speed,
                connections: 1,
                can_resume,
                segment_progress: segs,
                disk_path: Some(partial_path.to_string_lossy().to_string()),
                final_path: Some(final_target.to_string_lossy().to_string()),
                status: TaskStatus::Downloading,
                error_message: None,
            });
        }
    }

    file.flush().await?;
    drop(file);

    let final_total = if total_bytes > 0 {
        total_bytes
    } else {
        downloaded
    };

    on_progress(DownloadProgressUpdate {
        total_bytes: final_total,
        downloaded_bytes: final_total,
        download_speed: 0,
        connections: 0,
        can_resume,
        segment_progress: vec![1.0; 8],
        disk_path: Some(partial_path.to_string_lossy().to_string()),
        final_path: Some(final_target.to_string_lossy().to_string()),
        status: TaskStatus::Finalizing,
        error_message: None,
    });

    move_file_cross_volume(partial_path, final_target).await?;

    on_progress(DownloadProgressUpdate {
        total_bytes: final_total,
        downloaded_bytes: final_total,
        download_speed: 0,
        connections: 0,
        can_resume,
        segment_progress: vec![1.0; 8],
        disk_path: Some(final_target.to_string_lossy().to_string()),
        final_path: Some(final_target.to_string_lossy().to_string()),
        status: TaskStatus::Completed,
        error_message: None,
    });

    Ok(true)
}

fn build_linear_segments(ratio: f32) -> Vec<f32> {
    let filled = ratio.clamp(0.0, 1.0) * 8.0;
    (0..8)
        .map(|i| (filled - i as f32).clamp(0.0, 1.0))
        .collect()
}
