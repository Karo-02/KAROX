import type { BootstrapProvider } from '@/background/bootstrap-provider'
import { NativeBootstrap } from '@/background/native-bootstrap'
import { SafariBootstrap } from '@/background/safari-bootstrap'
import type { BrowserKind } from '@/shared/browser-kind'

export function createBootstrapProvider(
  browser: BrowserKind,
  options: { timeoutMs?: number } = {}
): BootstrapProvider {
  return browser === 'safari'
    ? new SafariBootstrap(options)
    : new NativeBootstrap(options)
}
