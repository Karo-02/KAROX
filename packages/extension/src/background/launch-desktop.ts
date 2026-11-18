import { NATIVE_HOST_NAME } from '@/background/bootstrap-provider'
import { log } from '@/background/log'
import { extensionBrowser as browser } from '@/shared/browser'

/**
 * Launch the KAROX desktop application into the system tray.
 * Uses Native Messaging host first, with custom protocol URL as fallback.
 */
export async function launchDesktopApp(): Promise<boolean> {
  // 1. Try Native Messaging Host
  try {
    const port = browser.runtime.connectNative(NATIVE_HOST_NAME)
    port.postMessage({ action: 'start', allowLaunch: true })
    setTimeout(() => {
      try {
        port.disconnect()
      } catch {
        // best-effort cleanup
      }
    }, 1000)
    log.info('[launchDesktopApp] Sent native launch signal')
  } catch (err) {
    log.info('[launchDesktopApp] connectNative skipped or failed', err)
  }

  // 2. Also trigger custom protocol URL as robust fallback
  try {
    if (browser.tabs?.create) {
      const tab = await browser.tabs.create({
        url: 'karox://launch?tray=1',
        active: false,
      })
      if (tab?.id !== undefined) {
        setTimeout(() => {
          try {
            void browser.tabs.remove(tab.id as number)
          } catch {
            // best-effort tab cleanup
          }
        }, 1500)
      }
      log.info('[launchDesktopApp] Sent protocol launch signal')
      return true
    }
  } catch (err) {
    log.info('[launchDesktopApp] protocol launch skipped or failed', err)
  }
  return false
}
