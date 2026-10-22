#![cfg(target_os = "linux")]

use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

use motrix_native_host::broker_protocol::encode_broker_message;
use motrix_native_host::protocol::{read_message, write_message};
use motrix_native_host::resolve::{ResolveError, ResolveResult};
use serde_json::{Value, json};

const CHROMIUM_ID: &str = "lggbokfckofcgjndaboioakcmincinpo";
const EDGE_ID: &str = "efcflljngohddnmfmebiamigoikmdfbf";

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(label: &str) -> Self {
        let id = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "motrix-flatpak-host-{label}-{}-{id}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("create temp directory");
        Self { path }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn make_executable(path: &Path, contents: &[u8]) {
    use std::os::unix::fs::PermissionsExt;

    fs::create_dir_all(path.parent().expect("executable parent")).expect("create parent");
    fs::write(path, contents).expect("write executable");
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).expect("make executable");
}

fn shell_octal(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("\\{byte:03o}")).collect()
}

fn shell_quote(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "'\"'\"'"))
}

fn command_with_home(program: &Path, temp: &TempDir) -> Command {
    let mut command = Command::new(program);
    command
        .env("HOME", temp.path.join("home"))
        .env("XDG_DATA_HOME", temp.path.join("data"))
        .env("XDG_CONFIG_HOME", temp.path.join("config"))
        .env_remove("FLATPAK_ID")
        .env_remove("MOTRIX_BRIDGE_DATA_DIR")
        .env_remove("KAROX_BRIDGE_DATA_DIR");
    command
}

fn install_companion(temp: &TempDir, flatpak: &Path) -> PathBuf {
    let source = Path::new(env!("CARGO_BIN_EXE_motrix-flatpak-native-host"));
    let output = command_with_home(source, temp)
        .arg("install")
        .arg("--flatpak-bin")
        .arg(flatpak)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .expect("run companion install");
    assert!(
        output.status.success(),
        "install failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    temp.path
        .join("data/karox/native-messaging/motrix-flatpak-native-host")
}

fn install_companion_with_umask(temp: &TempDir, flatpak: &Path, umask: &str) -> PathBuf {
    let source = Path::new(env!("CARGO_BIN_EXE_motrix-flatpak-native-host"));
    let output = Command::new("/bin/sh")
        .arg("-c")
        .arg(format!("umask {umask}; exec \"$@\""))
        .arg("motrix-flatpak-install")
        .arg(source)
        .arg("install")
        .arg("--flatpak-bin")
        .arg(flatpak)
        .env("HOME", temp.path.join("home"))
        .env("XDG_DATA_HOME", temp.path.join("data"))
        .env("XDG_CONFIG_HOME", temp.path.join("config"))
        .env_remove("FLATPAK_ID")
        .env_remove("MOTRIX_BRIDGE_DATA_DIR")
        .env_remove("KAROX_BRIDGE_DATA_DIR")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .expect("run companion install through shell");
    assert!(
        output.status.success(),
        "install failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    temp.path
        .join("data/karox/native-messaging/motrix-flatpak-native-host")
}

fn assert_mode(path: &Path, expected: u32) {
    use std::os::unix::fs::PermissionsExt;

    assert_eq!(
        fs::symlink_metadata(path)
            .unwrap_or_else(|_| panic!("metadata for {}", path.display()))
            .permissions()
            .mode()
            & 0o7777,
        expected,
        "unexpected mode for {}",
        path.display()
    );
}

fn browser_wire(allow_launch: bool) -> Vec<u8> {
    let mut wire = Vec::new();
    write_message(&mut wire, &json!({ "allowLaunch": allow_launch }))
        .expect("encode browser frame");
    wire
}

fn run_browser(installed: &Path, temp: &TempDir, origin: &str, wire: &[u8]) -> Output {
    spawn_browser(installed, temp, origin, wire, false)
}

/// Runs a caller the companion must refuse. The companion validates its
/// argv before it reads stdin, so it may exit and close the pipe before the
/// frame is written; that broken pipe is the expected rejection, not a test
/// failure. The caller still asserts the exit status, stdout and that Flatpak
/// was never reached.
fn run_rejected_browser(installed: &Path, temp: &TempDir, origin: &str, wire: &[u8]) -> Output {
    spawn_browser(installed, temp, origin, wire, true)
}

fn spawn_browser(
    installed: &Path,
    temp: &TempDir,
    origin: &str,
    wire: &[u8],
    may_close_stdin_early: bool,
) -> Output {
    let mut child = command_with_home(installed, temp)
        .arg(origin)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn installed companion");
    let mut stdin = child.stdin.take().expect("companion stdin");
    let written = stdin.write_all(wire);
    drop(stdin);
    let output = child.wait_with_output().expect("wait for companion");
    match written {
        Ok(()) => {}
        Err(error) if may_close_stdin_early && error.kind() == std::io::ErrorKind::BrokenPipe => {}
        Err(error) => panic!(
            "write browser frame: {error}; status: {}; stderr: {}",
            output.status,
            String::from_utf8_lossy(&output.stderr)
        ),
    }
    output
}

fn decode_only_browser_frame(stdout: &[u8]) -> Value {
    let mut cursor = Cursor::new(stdout);
    let result = read_message(&mut cursor).expect("decode browser response");
    assert_eq!(
        cursor.position() as usize,
        stdout.len(),
        "companion stdout contained bytes outside the browser protocol frame"
    );
    result
}

#[test]
fn install_uses_private_modes_even_with_a_permissive_umask() {
    let temp = TempDir::new("umask");
    let flatpak = temp.path.join("bin/flatpak");
    make_executable(&flatpak, b"#!/bin/sh\nexit 0\n");
    let installed = install_companion_with_umask(&temp, &flatpak, "000");

    for directory in [
        temp.path.join("home"),
        temp.path.join("home/.mozilla"),
        temp.path.join("home/.mozilla/native-messaging-hosts"),
        temp.path.join("data"),
        temp.path.join("data/karox"),
        temp.path.join("data/karox/native-messaging"),
        temp.path.join("config"),
        temp.path.join("config/karox"),
        temp.path.join("config/karox/native-messaging"),
        temp.path.join("config/google-chrome"),
        temp.path.join("config/google-chrome/NativeMessagingHosts"),
        temp.path.join("config/chromium"),
        temp.path.join("config/chromium/NativeMessagingHosts"),
        temp.path.join("config/microsoft-edge"),
        temp.path.join("config/microsoft-edge/NativeMessagingHosts"),
    ] {
        assert_mode(&directory, 0o700);
    }
    assert_mode(&installed, 0o700);
    assert_mode(
        &temp
            .path
            .join("config/karox/native-messaging/flatpak-companion.json"),
        0o600,
    );
    for host_name in ["app.motrix.bridge", "app.karox.bridge"] {
        let file = format!("{host_name}.json");
        for manifest in [
            temp.path
                .join("config/google-chrome/NativeMessagingHosts")
                .join(&file),
            temp.path
                .join("config/chromium/NativeMessagingHosts")
                .join(&file),
            temp.path
                .join("config/microsoft-edge/NativeMessagingHosts")
                .join(&file),
            temp.path
                .join("home/.mozilla/native-messaging-hosts")
                .join(&file),
        ] {
            assert_mode(&manifest, 0o600);
        }
    }
}

#[test]
fn installed_companion_validates_caller_and_reencodes_broker_output() {
    let temp = TempDir::new("browser");
    let flatpak = temp.path.join("bin/flatpak");
    let invoked = temp.path.join("flatpak-invoked");
    let private_response = encode_broker_message(&ResolveResult::Error {
        error: ResolveError::NotRunning,
    })
    .expect("encode private response");
    let script = format!(
        "#!/bin/sh\n\
         [ \"$#\" -eq 3 ] || exit 91\n\
         [ \"$1\" = run ] || exit 92\n\
         [ \"$2\" = --command=motrix-native-host-broker ] || exit 93\n\
         [ \"$3\" = io.github.Karo_02.KAROX ] || exit 94\n\
         printf x >> {}\n\
         cat >/dev/null\n\
         printf '{}'\n",
        shell_quote(&invoked),
        shell_octal(&private_response),
    );
    make_executable(&flatpak, script.as_bytes());
    let installed = install_companion(&temp, &flatpak);

    let output = run_browser(
        &installed,
        &temp,
        &format!("chrome-extension://{CHROMIUM_ID}/"),
        &browser_wire(false),
    );
    assert!(
        output.status.success(),
        "browser mode failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(
        decode_only_browser_frame(&output.stdout),
        json!({ "error": "motrix-not-running" })
    );
    assert_eq!(fs::read(&invoked).expect("invocation marker"), b"x");

    let edge_output = run_browser(
        &installed,
        &temp,
        &format!("chrome-extension://{EDGE_ID}/"),
        &browser_wire(false),
    );
    assert!(
        edge_output.status.success(),
        "Edge browser mode failed: {}",
        String::from_utf8_lossy(&edge_output.stderr)
    );
    assert_eq!(
        decode_only_browser_frame(&edge_output.stdout),
        json!({ "error": "motrix-not-running" })
    );
    assert_eq!(fs::read(&invoked).expect("invocation marker"), b"xx");

    let rejected = run_rejected_browser(
        &installed,
        &temp,
        "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/",
        &browser_wire(false),
    );
    assert!(!rejected.status.success());
    assert!(rejected.stdout.is_empty());
    assert!(
        String::from_utf8_lossy(&rejected.stderr).contains("Chromium caller is not allowlisted"),
        "untrusted caller must be refused by caller validation: {}",
        String::from_utf8_lossy(&rejected.stderr)
    );
    assert_eq!(
        fs::read(&invoked).expect("unchanged invocation marker"),
        b"xx",
        "untrusted caller reached Flatpak"
    );

    let pair = ResolveResult::request_pair(55_809, "AbCdEfGhIjKlMnOpQrStUv".into());
    let mut polluted = encode_broker_message(&pair).expect("encode private pair");
    polluted.push(b'x');
    let polluted_script = format!(
        "#!/bin/sh\ncat >/dev/null\nprintf '{}'\n",
        shell_octal(&polluted)
    );
    make_executable(&flatpak, polluted_script.as_bytes());
    let output = run_browser(
        &installed,
        &temp,
        &format!("chrome-extension://{CHROMIUM_ID}"),
        &browser_wire(false),
    );
    assert!(output.status.success());
    assert_eq!(
        decode_only_browser_frame(&output.stdout),
        json!({ "error": "motrix-not-running" }),
        "polluted private stdout must not be forwarded"
    );
}
