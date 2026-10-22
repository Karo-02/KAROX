import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getLogger } from '@core/logger'
import { RuntimeEnv } from '@shared/constants/runtime-env'
import { resolveEnvAlias } from '@shared/lib/env-alias'
import Database from 'better-sqlite3'
import { app, dialog } from 'electron'
import { i18n } from '../lib/i18n'
import type { DistributionContext } from './distribution-context'
import {
  flushMigrationLog,
  LEGACY_NOTE_FILE,
  type LegacyProfileMigrationDeps,
  type LegacyProfileMigrationResult,
  type MigrationLogger,
  type MigrationSkipReason,
  migrateLegacyProfile,
  runPostMigrationTasks,
} from './legacy-profile-migration'

export interface LegacyProfileMigrationHandle {
  readonly result: LegacyProfileMigrationResult
  /** Write the log lines buffered before the logger existed. */
  flushLog(logger: MigrationLogger): void
  /**
   * After `ready`, the locale, and the disclaimer: show the "Motrix is
   * running" notice when the import was deferred, and run pending one-shot
   * tasks recorded in the migration marker.
   */
  runPostReady(): Promise<void>
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const sleepCell = new Int32Array(new SharedArrayBuffer(4))

function sleepSync(ms: number): void {
  Atomics.wait(sleepCell, 0, 0, ms)
}

/**
 * Distributions that never import a Motrix profile:
 * - a user-data override (e2e, portable use) names its own profile;
 * - Windows packages (MSIX) get a per-package AppData container, and the
 *   platform services never consult the direct-install profile there;
 * - Snap keeps the profile under the snap's own `$SNAP_USER_DATA`, and a
 *   Motrix profile (another snap's data or `~/.config`) is not reachable
 *   through confinement;
 * - Flatpak keeps it under `~/.var/app/<KAROX id>`, and the sandbox cannot
 *   read another app's data or the host `~/.config`.
 * Snap and Flatpak are detected from their runtime variables alone, so any
 * sandbox is treated as unsupported rather than only a valid KAROX one.
 */
function resolveSkipReason(
  distributionContext: DistributionContext
): MigrationSkipReason | null {
  if (resolveEnvAlias(process.env, RuntimeEnv.USER_DATA).value) {
    return 'user-data-override'
  }
  if (distributionContext.isWindowsPackage) return 'windows-package'
  if (process.platform === 'linux' && app.isPackaged) {
    if (process.env.SNAP) return 'snap'
    if (process.env.FLATPAK_ID) return 'flatpak'
  }
  return null
}

function createDeps(): LegacyProfileMigrationDeps {
  return {
    fs,
    path,
    platform: process.platform,
    openDatabase: (file, options) => new Database(file, options),
    isProcessAlive,
    hostname: () => os.hostname(),
    now: () => Date.now(),
    sleep: sleepSync,
    pid: process.pid,
    appVersion: app.getVersion(),
  }
}

/**
 * Run the legacy profile import synchronously. Call it right after the
 * platform services pin the profile, before anything opens a file in it.
 */
export function runLegacyProfileMigrationAtStartup(options: {
  userDataDir: string
  distributionContext: DistributionContext
}): LegacyProfileMigrationHandle {
  const deps = createDeps()
  const result = migrateLegacyProfile(
    {
      targetDir: options.userDataDir,
      skipReason: resolveSkipReason(options.distributionContext),
    },
    deps
  )

  return {
    result,
    flushLog: (logger) => flushMigrationLog(result.logs, logger),
    async runPostReady() {
      const log = getLogger('legacy-profile-migration')
      if (result.motrixRunning) {
        // Non-blocking: startup continues while the notice is open.
        void dialog
          .showMessageBox({
            type: 'info',
            title: i18n.t('legacyMigration.motrixRunning.title'),
            message: i18n.t('legacyMigration.motrixRunning.message'),
            detail: i18n.t('legacyMigration.motrixRunning.detail'),
            buttons: [i18n.t('common.close')],
          })
          .catch((err) =>
            log.warn({ err }, 'could not show the Motrix running notice')
          )
      }
      await runPostMigrationTasks(
        options.userDataDir,
        {
          legacyNote: (marker) => {
            if (!marker.from) return
            // A new file beside the Motrix data; nothing there is modified.
            const note = `${i18n.t('legacyMigration.note', {
              target: options.userDataDir,
            })}\n`
            try {
              fs.writeFileSync(path.join(marker.from, LEGACY_NOTE_FILE), note, {
                flag: 'wx',
              })
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
                throw error
            }
          },
          // TODO: re-run AppImage desktop integration for the imported
          // profile. Nothing does this yet; today the per-start
          // setupAppImageIntegration() asks for KAROX's own consent because
          // Motrix's appimage-integration.json is not copied.
          appImageIntegration: () => {
            log.info('AppImage re-integration after import is not implemented')
          },
          // TODO: re-register KAROX as the default torrent/magnet handler when
          // Motrix held those associations. Nothing does this yet; the
          // per-start protocolManager.register() applies the imported
          // protocol preferences to the KAROX executable only.
          defaultApps: () => {
            log.info(
              'default-app re-registration after import is not implemented'
            )
          },
        },
        deps,
        log
      )
    },
  }
}
