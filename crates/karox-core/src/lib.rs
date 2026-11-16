pub mod api;
pub mod domain;
pub mod engine;
pub mod ffi;
pub mod queue;

// Flutter Rust Bridge entry point
#[cfg(feature = "flutter")]
mod frb_generated;

pub use domain::{DownloadQueue, DownloadTask, TaskKind, TaskStatus};
pub use engine::Aria2Client;
pub use queue::QueueScheduler;
