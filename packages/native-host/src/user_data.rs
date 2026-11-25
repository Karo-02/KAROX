use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use serde::Deserialize;

use crate::KAROX_FLATPAK_ID;
use crate::endpoint::is_owner_only;

// TODO(rebrand): rename together with the `motrix-native-host` binary.
pub const DEVELOPMENT_HOST_CONFIG_NAME: &str = "motrix-native-host.dev.json";
const MAX_DEVELOPMENT_HOST_CONFIG_BYTES: usize = 4 * 1024;

/// Directory name of the desktop profile under the platform AppData root.
/// Must match the `BRAND.productName` profile pinned by
/// `src/main/platform/services.ts`.
pub const PROFILE_DIR_NAME: &str = "KAROX";
/// Profile override, read like the app's `resolveEnvAlias(env, 'USER_DATA')`.
pub const USER_DATA_ENV: &str = "KAROX_USER_DATA";
/// Deprecated profile override, read only when [`USER_DATA_ENV`] is unset.
pub const LEGACY_USER_DATA_ENV: &str = "MOTRIX_USER_DATA";
/// Bridge-directory override, read like `resolveEnvAlias(env, 'BRIDGE_DATA_DIR')`.
pub const BRIDGE_DATA_DIR_ENV: &str = "KAROX_BRIDGE_DATA_DIR";
/// Deprecated bridge-directory override, read only when
/// [`BRIDGE_DATA_DIR_ENV`] is unset.
pub const LEGACY_BRIDGE_DATA_DIR_ENV: &str = "MOTRIX_BRIDGE_DATA_DIR";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DevelopmentHostConfig {
    #[serde(rename = "bridgeDataDir")]
    bridge_data_dir: String,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum NativeHostPlatform {
    Darwin,
    Linux,
    Win32,
}

pub fn current_platform() -> NativeHostPlatform {
    #[cfg(target_os = "macos")]
    {
        NativeHostPlatform::Darwin
    }
    #[cfg(target_os = "linux")]
    {
        NativeHostPlatform::Linux
    }
    #[cfg(target_os = "windows")]
    {
        NativeHostPlatform::Win32
    }
}

/// Mirrors the app's `resolveEnvAlias`: the `KAROX_*` value wins, the
/// deprecated `MOTRIX_*` value is used only when it is unset, and an empty
/// value counts as unset.
pub fn env_alias(primary: Option<OsString>, legacy: Option<OsString>) -> Option<OsString> {
    primary
        .filter(|value| !value.is_empty())
        .or_else(|| legacy.filter(|value| !value.is_empty()))
}

/// The packaged desktop profile, `<appData>/KAROX`, where `<appData>` is what
/// Electron's `app.getPath('appData')` resolves to for the same user. It is
/// never the Motrix profile: a side-by-side Motrix keeps its own endpoint.
///
/// Unpackaged (`KAROX-dev`) builds reach the host through the development
/// sidecar instead. Windows-package (`KAROX-Store`) profiles live in
/// package-virtualized AppData that a browser-spawned host does not see.
pub fn resolve_native_host_user_data_dir(
    platform: NativeHostPlatform,
    home: &Path,
    roaming_app_data: Option<&OsStr>,
    xdg_config_home: Option<&OsStr>,
) -> PathBuf {
    let app_data = match platform {
        NativeHostPlatform::Darwin => home.join("Library").join("Application Support"),
        NativeHostPlatform::Linux => xdg_config_home
            .and_then(absolute_directory_from_env)
            .unwrap_or_else(|| home.join(".config")),
        NativeHostPlatform::Win32 => roaming_app_data
            .filter(|value| !value.to_string_lossy().trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("AppData").join("Roaming")),
    };
    app_data.join(PROFILE_DIR_NAME)
}

pub fn native_host_user_data_dir() -> Option<PathBuf> {
    resolve_native_host_user_data_dir_with_override(
        current_platform(),
        env_alias(
            std::env::var_os(USER_DATA_ENV),
            std::env::var_os(LEGACY_USER_DATA_ENV),
        )
        .as_deref(),
        home::home_dir().as_deref(),
        std::env::var_os("APPDATA").as_deref(),
        std::env::var_os("XDG_CONFIG_HOME").as_deref(),
    )
}

/// A present profile override replaces the platform default and fails closed
/// when malformed, as the app refuses a relative `KAROX_USER_DATA`.
fn resolve_native_host_user_data_dir_with_override(
    platform: NativeHostPlatform,
    user_data_override: Option<&OsStr>,
    home: Option<&Path>,
    roaming_app_data: Option<&OsStr>,
    xdg_config_home: Option<&OsStr>,
) -> Option<PathBuf> {
    match user_data_override {
        Some(value) => absolute_directory_from_env(value),
        None => resolve_native_host_user_data_dir_from_optional_home(
            platform,
            home,
            roaming_app_data,
            xdg_config_home,
        ),
    }
}

pub(crate) fn absolute_directory_from_env(value: &OsStr) -> Option<PathBuf> {
    let text = value.to_str()?;
    if text.is_empty() || text.trim() != text {
        return None;
    }

    let path = PathBuf::from(value);
    if !path.is_absolute()
        || path.parent().is_none()
        || path
            .components()
            .any(|component| matches!(component, Component::CurDir | Component::ParentDir))
    {
        return None;
    }
    Some(path)
}

pub fn resolve_bridge_data_dir(
    user_data: Option<&Path>,
    override_data_dir: Option<&OsStr>,
) -> Option<PathBuf> {
    match override_data_dir {
        Some(value) => absolute_directory_from_env(value),
        None => user_data.map(|base| base.join("bridge")),
    }
}

pub fn native_host_bridge_data_dir(user_data: Option<&Path>) -> Option<PathBuf> {
    let override_data_dir = env_alias(
        std::env::var_os(BRIDGE_DATA_DIR_ENV),
        std::env::var_os(LEGACY_BRIDGE_DATA_DIR_ENV),
    );
    let development_data_dir = if override_data_dir.is_none() {
        std::env::current_exe()
            .ok()
            .as_deref()
            .and_then(read_development_bridge_data_dir)
    } else {
        None
    };
    resolve_native_host_bridge_data_dir(
        user_data,
        override_data_dir.as_deref(),
        development_data_dir,
    )
}

fn resolve_native_host_bridge_data_dir(
    user_data: Option<&Path>,
    override_data_dir: Option<&OsStr>,
    development_data_dir: Option<PathBuf>,
) -> Option<PathBuf> {
    match override_data_dir {
        Some(value) => resolve_bridge_data_dir(user_data, Some(value)),
        None => development_data_dir.or_else(|| user_data.map(|base| base.join("bridge"))),
    }
}

fn read_development_bridge_data_dir(executable_path: &Path) -> Option<PathBuf> {
    let config_path = executable_path.parent()?.join(DEVELOPMENT_HOST_CONFIG_NAME);
    let file = File::open(config_path).ok()?;
    if !is_owner_only(&file) {
        return None;
    }

    let mut bytes = Vec::new();
    file.take((MAX_DEVELOPMENT_HOST_CONFIG_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() > MAX_DEVELOPMENT_HOST_CONFIG_BYTES {
        return None;
    }

    let config: DevelopmentHostConfig = serde_json::from_slice(&bytes).ok()?;
    absolute_directory_from_env(OsStr::new(&config.bridge_data_dir))
}

/// Resolve the bridge directory visible inside the KAROX Flatpak sandbox:
/// `$XDG_CONFIG_HOME/KAROX/bridge`, the path `start-karox` exports to the app
/// as `KAROX_BRIDGE_DATA_DIR`.
///
/// The broker must not fall back to the host user's home directory: that can
/// point at a different endpoint namespace when Flatpak environment setup is
/// incomplete or spoofed.
pub fn resolve_flatpak_bridge_data_dir(
    flatpak_id: Option<&OsStr>,
    xdg_config_home: Option<&OsStr>,
) -> Option<PathBuf> {
    if flatpak_id != Some(OsStr::new(KAROX_FLATPAK_ID)) {
        return None;
    }
    absolute_directory_from_env(xdg_config_home?)
        .map(|config_home| config_home.join(PROFILE_DIR_NAME).join("bridge"))
}

fn resolve_native_host_user_data_dir_from_optional_home(
    platform: NativeHostPlatform,
    home: Option<&Path>,
    roaming_app_data: Option<&OsStr>,
    xdg_config_home: Option<&OsStr>,
) -> Option<PathBuf> {
    if platform == NativeHostPlatform::Win32
        && let Some(roaming_root) =
            roaming_app_data.filter(|value| !value.to_string_lossy().trim().is_empty())
    {
        return Some(PathBuf::from(roaming_root).join(PROFILE_DIR_NAME));
    }
    let home = home?;
    Some(resolve_native_host_user_data_dir(
        platform,
        home,
        roaming_app_data,
        xdg_config_home,
    ))
}

pub fn endpoint_path(base: &Path) -> PathBuf {
    base.join("bridge").join("endpoint.json")
}

pub fn bridge_endpoint_path(bridge_data_dir: &Path) -> PathBuf {
    bridge_data_dir.join("endpoint.json")
}

#[cfg(test)]
mod tests {
    use std::ffi::{OsStr, OsString};
    #[cfg(unix)]
    use std::fs;
    use std::path::{Path, PathBuf};
    #[cfg(unix)]
    use std::time::{SystemTime, UNIX_EPOCH};

    #[cfg(unix)]
    use super::resolve_flatpak_bridge_data_dir;
    use super::resolve_native_host_user_data_dir_from_optional_home;
    #[cfg(unix)]
    use super::resolve_native_host_user_data_dir_with_override;
    #[cfg(unix)]
    use super::{DEVELOPMENT_HOST_CONFIG_NAME, read_development_bridge_data_dir};
    use super::{
        NativeHostPlatform, bridge_endpoint_path, endpoint_path, env_alias,
        resolve_bridge_data_dir, resolve_native_host_bridge_data_dir,
        resolve_native_host_user_data_dir,
    };

    #[cfg(unix)]
    fn temp_dir(label: &str) -> PathBuf {
        let id = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "motrix-native-host-user-data-{label}-{}-{id}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("create temp directory");
        path
    }

    #[test]
    fn resolves_the_karox_profile_on_macos_and_linux() {
        assert_eq!(
            resolve_native_host_user_data_dir(
                NativeHostPlatform::Darwin,
                Path::new("/Users/me"),
                None,
                None,
            ),
            PathBuf::from("/Users/me/Library/Application Support/KAROX")
        );
        assert_eq!(
            resolve_native_host_user_data_dir(
                NativeHostPlatform::Linux,
                Path::new("/home/me"),
                None,
                None,
            ),
            PathBuf::from("/home/me/.config/KAROX")
        );
    }

    // `NativeHostPlatform::Linux` only runs on a Unix host, where a leading
    // `/` is absolute. On Windows `Path::is_absolute` needs a drive or UNC
    // prefix, so `/data/xdg-config` would correctly be rejected there.
    #[cfg(unix)]
    #[test]
    fn linux_profile_follows_an_absolute_xdg_config_home_like_electron_app_data() {
        assert_eq!(
            resolve_native_host_user_data_dir(
                NativeHostPlatform::Linux,
                Path::new("/home/me"),
                None,
                Some(OsStr::new("/data/xdg-config")),
            ),
            PathBuf::from("/data/xdg-config/KAROX")
        );
        for invalid in ["", "relative/config", "/data/../escape"] {
            assert_eq!(
                resolve_native_host_user_data_dir(
                    NativeHostPlatform::Linux,
                    Path::new("/home/me"),
                    None,
                    Some(OsStr::new(invalid)),
                ),
                PathBuf::from("/home/me/.config/KAROX"),
                "{invalid:?} must fall back to ~/.config"
            );
        }
    }

    #[test]
    fn never_resolves_the_motrix_profile() {
        for platform in [
            NativeHostPlatform::Darwin,
            NativeHostPlatform::Linux,
            NativeHostPlatform::Win32,
        ] {
            let resolved = resolve_native_host_user_data_dir(
                platform,
                Path::new("/home/me"),
                Some(OsStr::new("/home/me/AppData/Roaming")),
                None,
            );
            assert_eq!(
                resolved.file_name(),
                Some(OsStr::new("KAROX")),
                "{platform:?}"
            );
            assert!(
                !resolved
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .contains("motrix"),
                "{platform:?} resolved {resolved:?}"
            );
        }
    }

    #[test]
    fn resolves_windows_roaming_path_and_fallback() {
        assert_eq!(
            resolve_native_host_user_data_dir(
                NativeHostPlatform::Win32,
                Path::new("C:/Users/me"),
                Some(OsStr::new("Z:/Profiles/me/Roaming")),
                None,
            ),
            PathBuf::from("Z:/Profiles/me/Roaming").join("KAROX")
        );
        assert_eq!(
            resolve_native_host_user_data_dir(
                NativeHostPlatform::Win32,
                Path::new("C:/Users/me"),
                Some(OsStr::new("  ")),
                None,
            ),
            PathBuf::from("C:/Users/me")
                .join("AppData")
                .join("Roaming")
                .join("KAROX")
        );
    }

    #[test]
    fn windows_appdata_does_not_require_home_resolution() {
        assert_eq!(
            resolve_native_host_user_data_dir_from_optional_home(
                NativeHostPlatform::Win32,
                None,
                Some(OsStr::new("Z:/Profiles/me/Roaming")),
                None,
            ),
            Some(PathBuf::from("Z:/Profiles/me/Roaming").join("KAROX"))
        );
        assert_eq!(
            resolve_native_host_user_data_dir_from_optional_home(
                NativeHostPlatform::Win32,
                None,
                Some(OsStr::new(" ")),
                None,
            ),
            None
        );
    }

    #[test]
    fn env_alias_prefers_karox_and_treats_empty_as_unset() {
        let karox = Some(OsString::from("/karox"));
        let motrix = Some(OsString::from("/motrix"));
        assert_eq!(env_alias(karox.clone(), motrix.clone()), karox);
        assert_eq!(env_alias(None, motrix.clone()), motrix);
        assert_eq!(env_alias(Some(OsString::new()), motrix.clone()), motrix);
        assert_eq!(
            env_alias(Some(OsString::new()), Some(OsString::new())),
            None
        );
        assert_eq!(env_alias(None, None), None);
    }

    #[cfg(unix)]
    #[test]
    fn user_data_override_replaces_the_profile_and_fails_closed() {
        assert_eq!(
            resolve_native_host_user_data_dir_with_override(
                NativeHostPlatform::Linux,
                Some(OsStr::new("/data/custom-profile")),
                Some(Path::new("/home/me")),
                None,
                None,
            ),
            Some(PathBuf::from("/data/custom-profile"))
        );
        assert_eq!(
            resolve_native_host_user_data_dir_with_override(
                NativeHostPlatform::Linux,
                None,
                Some(Path::new("/home/me")),
                None,
                None,
            ),
            Some(PathBuf::from("/home/me/.config/KAROX"))
        );
        for invalid in [" ", "relative/profile", "/"] {
            assert_eq!(
                resolve_native_host_user_data_dir_with_override(
                    NativeHostPlatform::Linux,
                    Some(OsStr::new(invalid)),
                    Some(Path::new("/home/me")),
                    None,
                    None,
                ),
                None,
                "{invalid:?} must not fall back to the default profile"
            );
        }
    }

    #[test]
    fn endpoint_is_under_bridge_directory() {
        assert_eq!(
            endpoint_path(Path::new("/data/KAROX")),
            PathBuf::from("/data/KAROX/bridge/endpoint.json")
        );
        assert_eq!(
            bridge_endpoint_path(Path::new("/data/shared-bridge")),
            PathBuf::from("/data/shared-bridge/endpoint.json")
        );
    }

    #[test]
    fn bridge_data_override_is_absolute_and_replaces_the_fallback() {
        #[cfg(windows)]
        let override_dir = PathBuf::from(r"C:\data\snap\common\bridge");
        #[cfg(not(windows))]
        let override_dir = PathBuf::from("/data/snap/common/bridge");

        assert_eq!(
            resolve_bridge_data_dir(
                Some(Path::new("/data/KAROX")),
                Some(override_dir.as_os_str()),
            ),
            Some(override_dir)
        );
        assert_eq!(
            resolve_bridge_data_dir(Some(Path::new("/data/KAROX")), None),
            Some(PathBuf::from("/data/KAROX/bridge"))
        );
        assert_eq!(resolve_bridge_data_dir(None, None), None);
    }

    #[test]
    fn development_config_precedes_the_production_profile_but_not_the_environment() {
        let root = std::env::temp_dir().join("motrix-native-host-precedence");
        let production = root.join("KAROX");
        let development = root.join("KAROX-dev").join("bridge");
        let override_dir = root.join("custom").join("bridge");
        assert_eq!(
            resolve_native_host_bridge_data_dir(
                Some(production.as_path()),
                None,
                Some(development.clone()),
            ),
            Some(development)
        );
        assert_eq!(
            resolve_native_host_bridge_data_dir(
                Some(production.as_path()),
                Some(override_dir.as_os_str()),
                Some(root.join("KAROX-dev").join("bridge")),
            ),
            Some(override_dir)
        );
    }

    #[cfg(unix)]
    #[test]
    fn reads_only_an_owner_only_development_config_beside_the_executable() {
        use std::os::unix::fs::PermissionsExt;

        let directory = temp_dir("development-config");
        let executable = directory.join("motrix-native-host");
        let config_path = directory.join(DEVELOPMENT_HOST_CONFIG_NAME);
        fs::write(
            &config_path,
            r#"{"bridgeDataDir":"/data/KAROX-dev/bridge"}"#,
        )
        .expect("write development config");
        fs::set_permissions(&config_path, fs::Permissions::from_mode(0o600))
            .expect("secure development config");

        assert_eq!(
            read_development_bridge_data_dir(&executable),
            Some(PathBuf::from("/data/KAROX-dev/bridge"))
        );

        fs::set_permissions(&config_path, fs::Permissions::from_mode(0o644))
            .expect("widen development config permissions");
        assert_eq!(read_development_bridge_data_dir(&executable), None);
        fs::remove_dir_all(directory).expect("remove temp directory");
    }

    #[cfg(unix)]
    #[test]
    fn flatpak_bridge_requires_the_exact_app_id_and_absolute_xdg_config_home() {
        let config_home = "/home/me/.var/app/io.github.Karo_02.KAROX/config";
        assert_eq!(
            resolve_flatpak_bridge_data_dir(
                Some(OsStr::new("io.github.Karo_02.KAROX")),
                Some(OsStr::new(config_home)),
            ),
            Some(PathBuf::from(
                "/home/me/.var/app/io.github.Karo_02.KAROX/config/KAROX/bridge"
            ))
        );
        // A side-by-side Motrix Flatpak is never treated as this app.
        for flatpak_id in [
            None,
            Some(OsStr::new("org.example.Other")),
            Some(OsStr::new("app.motrix.native")),
        ] {
            assert_eq!(
                resolve_flatpak_bridge_data_dir(flatpak_id, Some(OsStr::new(config_home))),
                None
            );
        }
        for config_home in [
            None,
            Some(OsStr::new("relative/config")),
            Some(OsStr::new("/")),
        ] {
            assert_eq!(
                resolve_flatpak_bridge_data_dir(
                    Some(OsStr::new("io.github.Karo_02.KAROX")),
                    config_home,
                ),
                None
            );
        }
    }

    #[test]
    fn malformed_bridge_data_override_fails_closed() {
        for invalid in [
            "",
            " ",
            "relative/bridge",
            "/",
            "/data/common/../escape",
            "/data/common/bridge ",
        ] {
            assert_eq!(
                resolve_bridge_data_dir(Some(Path::new("/fallback")), Some(OsStr::new(invalid))),
                None,
                "{invalid:?} must not fall back to user data",
            );
        }
    }
}
