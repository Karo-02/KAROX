import type { DownloadCaptureCoordinator } from './download-capture-coordinator'

/**
 * Wraps a bridge runtime so every pending browser capture settles as
 * `cancelled` before the runtime shuts down. A `download/submit` held for the
 * user's decision is tracked work of the listener; without this, stopping or
 * restarting the bridge waits for the dialog or its timeout.
 */
export function cancelCapturesBeforeShutdown<
  R extends { shutdown: () => Promise<void> },
>(runtime: R, coordinator: Pick<DownloadCaptureCoordinator, 'cancelAll'>): R {
  return {
    ...runtime,
    shutdown: async () => {
      coordinator.cancelAll()
      await runtime.shutdown()
    },
  }
}
