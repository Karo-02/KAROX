use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};

use super::{
    CompanionError, FLATPAK_COMPANION_BINARY, KAROX_NATIVE_MESSAGING_HOST_NAME,
    NATIVE_MESSAGING_HOST_NAME,
};

/// Host names registered next to each other, the shared name first.
const HOST_NAMES: [&str; 2] = [NATIVE_MESSAGING_HOST_NAME, KAROX_NATIVE_MESSAGING_HOST_NAME];
const COMPANION_DIR_NAME: &str = "karox";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ManifestFamily {
    Chromium,
    Firefox,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ManifestTarget {
    /// Native Messaging host name this manifest registers.
    pub host_name: &'static str,
    pub family: ManifestFamily,
    pub path: PathBuf,
}

impl ManifestTarget {
    /// Whether the name is shared with a possible side-by-side Motrix, so an
    /// existing manifest may belong to another program.
    pub fn is_shared_host(&self) -> bool {
        self.host_name == NATIVE_MESSAGING_HOST_NAME
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CompanionPaths {
    pub home_root: PathBuf,
    pub data_root: PathBuf,
    pub config_root: PathBuf,
    pub binary: PathBuf,
    pub config: PathBuf,
    pub manifests: Vec<ManifestTarget>,
}

pub(super) fn absolute_root(value: &OsStr, label: &str) -> Result<PathBuf, CompanionError> {
    let text = value
        .to_str()
        .ok_or_else(|| CompanionError::new(format!("{label} must be valid UTF-8")))?;
    if text.is_empty() || text.trim() != text {
        return Err(CompanionError::new(format!(
            "{label} must not be empty or padded"
        )));
    }
    let path = PathBuf::from(value);
    if !path.is_absolute()
        || path.parent().is_none()
        || path
            .components()
            .any(|component| matches!(component, Component::CurDir | Component::ParentDir))
    {
        return Err(CompanionError::new(format!(
            "{label} must be a canonical absolute path"
        )));
    }
    Ok(path)
}

pub fn resolve_companion_paths(
    home: &Path,
    xdg_data_home: Option<&OsStr>,
    xdg_config_home: Option<&OsStr>,
) -> Result<CompanionPaths, CompanionError> {
    let home = absolute_root(home.as_os_str(), "home")?;
    let data_home = match xdg_data_home {
        Some(value) if !value.is_empty() => absolute_root(value, "XDG_DATA_HOME")?,
        Some(_) | None => home.join(".local").join("share"),
    };
    let config_home = match xdg_config_home {
        Some(value) if !value.is_empty() => absolute_root(value, "XDG_CONFIG_HOME")?,
        Some(_) | None => home.join(".config"),
    };
    // KAROX-owned directories: a side-by-side Motrix companion lives under
    // `motrix/native-messaging` with the same file names, and its config would
    // otherwise read as ours and let an install silently replace it.
    let binary = data_home
        .join(COMPANION_DIR_NAME)
        .join("native-messaging")
        .join(FLATPAK_COMPANION_BINARY);
    let config = config_home
        .join(COMPANION_DIR_NAME)
        .join("native-messaging")
        .join("flatpak-companion.json");
    let manifests = HOST_NAMES
        .into_iter()
        .flat_map(|host_name| {
            let file_name = format!("{host_name}.json");
            let chromium = |browser: &str| ManifestTarget {
                host_name,
                family: ManifestFamily::Chromium,
                path: config_home
                    .join(browser)
                    .join("NativeMessagingHosts")
                    .join(&file_name),
            };
            [
                chromium("google-chrome"),
                chromium("chromium"),
                chromium("microsoft-edge"),
                ManifestTarget {
                    host_name,
                    family: ManifestFamily::Firefox,
                    path: home
                        .join(".mozilla")
                        .join("native-messaging-hosts")
                        .join(&file_name),
                },
            ]
        })
        .collect();
    Ok(CompanionPaths {
        home_root: home,
        data_root: data_home,
        config_root: config_home,
        binary,
        config,
        manifests,
    })
}

pub fn current_companion_paths() -> Result<CompanionPaths, CompanionError> {
    let home = home::home_dir().ok_or_else(|| CompanionError::new("home directory unavailable"))?;
    resolve_companion_paths(
        &home,
        std::env::var_os("XDG_DATA_HOME").as_deref(),
        std::env::var_os("XDG_CONFIG_HOME").as_deref(),
    )
}
