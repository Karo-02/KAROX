pub mod client;
pub mod downloader;

pub use client::Aria2Client;
pub use downloader::{
    resolve_staging_dir, run_http_download, sanitize_filename, unique_final_path,
    DownloadProgressUpdate, DEFAULT_DOWNLOAD_DATA_DIR,
};
