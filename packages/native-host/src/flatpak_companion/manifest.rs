use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::allowlist::NativeMessagingAllowlist;
use super::paths::{ManifestFamily, ManifestTarget};
use super::secure_fs::read_limited;
use super::{CompanionError, NATIVE_MESSAGING_HOST_NAME};
use crate::broker_protocol::MAX_BROKER_MESSAGE_BYTES;

fn manifest_description(host_name: &str) -> &'static str {
    if host_name == NATIVE_MESSAGING_HOST_NAME {
        "Motrix browser download bridge"
    } else {
        "KAROX browser download bridge"
    }
}

#[derive(Serialize)]
struct ChromiumManifest<'a> {
    name: &'static str,
    description: &'static str,
    path: &'a Path,
    r#type: &'static str,
    allowed_origins: Vec<String>,
}

#[derive(Serialize)]
struct FirefoxManifest<'a> {
    name: &'static str,
    description: &'static str,
    path: &'a Path,
    r#type: &'static str,
    allowed_extensions: &'a [String],
}

pub(super) fn manifest_bytes(
    target: &ManifestTarget,
    binary: &Path,
    allowlist: &NativeMessagingAllowlist,
) -> Result<Vec<u8>, CompanionError> {
    let value = match target.family {
        ManifestFamily::Chromium => serde_json::to_value(ChromiumManifest {
            name: target.host_name,
            description: manifest_description(target.host_name),
            path: binary,
            r#type: "stdio",
            allowed_origins: allowlist
                .chromium
                .iter()
                .map(|id| format!("chrome-extension://{id}/"))
                .collect(),
        }),
        ManifestFamily::Firefox => serde_json::to_value(FirefoxManifest {
            name: target.host_name,
            description: manifest_description(target.host_name),
            path: binary,
            r#type: "stdio",
            allowed_extensions: &allowlist.firefox,
        }),
    }
    .map_err(|error| CompanionError::new(format!("serialize manifest: {error}")))?;
    let mut bytes = serde_json::to_vec_pretty(&value)
        .map_err(|error| CompanionError::new(format!("serialize manifest: {error}")))?;
    bytes.push(b'\n');
    Ok(bytes)
}

#[derive(Deserialize)]
struct ManifestOwnership {
    name: String,
    path: PathBuf,
}

pub(super) fn manifest_points_to(path: &Path, binary: &Path, host_name: &str) -> bool {
    let Ok(bytes) = read_limited(path, MAX_BROKER_MESSAGE_BYTES as u64) else {
        return false;
    };
    serde_json::from_slice::<ManifestOwnership>(&bytes)
        .is_ok_and(|manifest| manifest.name == host_name && manifest.path == binary)
}
