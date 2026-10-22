// ffmpeg-detect-electron — Electron shell factory for ffmpeg detection.
//
// Builds a closure that reads the live MediaSettings.ffmpegBinaryPath on every
// invocation (so toggling the setting takes effect without restarting the
// detector), derives the userData binaries dir from the caller-provided
// userDataDir, and delegates to detectInOrder. The wrapper itself does NOT
// import electron — the caller (main/index.ts) passes app.getPath('userData').
//
// Returns the enriched FfmpegDetectionResult for explicit Settings checks.
// Startup uses the separate non-executing locator.

import path from 'node:path'
import {
  detectInOrder,
  type FfmpegDetectionResult,
} from '@core/plugin/capabilities/ffmpeg-detect'
import type { SettingsManager } from '@core/settings/settings-manager'
import { RuntimeEnv } from '@shared/constants/runtime-env'
import { resolveEnvAlias } from '@shared/lib/env-alias'
import { makeElectronFfmpegProbe } from './ffmpeg-probe-electron'

export interface ElectronFfmpegDetectOptions {
  settingsManager: SettingsManager
  /** Caller-provided. Electron's app.getPath('userData'). The wrapper itself does NOT import electron. */
  userDataDir: string
}

/**
 * Desktop builds document KAROX_FFMPEG_BIN. Keep the earlier FFMPEG_PATH
 * spelling as a fallback for existing installations. Each name also accepts
 * its deprecated MOTRIX_ form, and an empty value counts as unset.
 */
export function resolveElectronFfmpegEnvPath(
  env: NodeJS.ProcessEnv = process.env
): string | null {
  return (
    resolveEnvAlias(env, RuntimeEnv.FFMPEG_BIN).value ??
    resolveEnvAlias(env, RuntimeEnv.FFMPEG_PATH).value ??
    null
  )
}

export function makeElectronFfmpegDetect(
  opts: ElectronFfmpegDetectOptions
): () => Promise<FfmpegDetectionResult> {
  const userDataBinariesDir = path.join(opts.userDataDir, 'binaries')
  const probe = makeElectronFfmpegProbe({ userDataDir: opts.userDataDir })
  return async () =>
    detectInOrder(
      {
        manualPath: opts.settingsManager.get().media.ffmpegBinaryPath,
        userDataBinariesDir,
        platform: process.platform,
        envPath: resolveElectronFfmpegEnvPath(),
      },
      probe
    )
}
