/**
 * Host version that plugin compatibility is evaluated against.
 *
 * Plugins and registry entries declare the Motrix plugin contract they need in
 * `engines.motrix` (for example `>=2.0.0` or `^2.0.0`). KAROX started its own
 * product version line at 1.0.0, but it still implements the plugin contract
 * of Motrix 2.0.0-beta.46, the release it was forked from. Comparing those
 * ranges with the KAROX product version would reject every plugin written for
 * Motrix 2.x, so every `engines.motrix` check uses this constant instead:
 * manifest parsing (discovery, install, dev watcher, builtin overlays), the
 * registry `compatible` flag, and `CheckPluginCompatibility`.
 *
 * Use it only for plugin and registry compatibility. The product version
 * (`app.getVersion()` / `KAROX_APP_VERSION`) remains the source for the
 * updater, About, the bridge handshake, and the plugin `app.version`
 * snapshot, which reports the running product.
 *
 * Raise it only when the host gains plugin-contract features that a newer
 * Motrix plugin API version describes. `semverSatisfies` compares the numeric
 * major.minor.patch core, so this value behaves as 2.0.0 for range checks.
 */
export const PLUGIN_HOST_COMPAT_VERSION = '2.0.0-beta.46'
