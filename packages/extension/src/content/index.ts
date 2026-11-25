// MUST be first: the shared bootstrap makes `browser.*` available in Chromium.

import { ContentRuntime } from '@/content/content-runtime'
import { initLinkSelectionListener } from '@/content/link-selection-button'

const rt = new ContentRuntime(location.href)
if (rt.adapterId !== null) {
  void rt.bootstrap()
  rt.attach()
  console.log(`[motrix-ext][content] adapter ${rt.adapterId} attached`)
}

if (typeof window !== 'undefined' && window === window.top) {
  initLinkSelectionListener()
}
