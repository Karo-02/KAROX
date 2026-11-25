import { extensionBrowser as browser } from '@/shared/browser'

export interface ExtractedLink {
  url: string
  text?: string
  kind: 'link'
}

const URL_REGEX =
  /(?:https?:\/\/[^\s<>"'{}|\\^`]+|magnet:\?xt=urn:btih:[a-zA-Z0-9]{32,40}[^\s<>"'{}|\\^`]*)/gi

export function isDownloadableUrl(url: string): boolean {
  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      const parsed = new URL(url)
      return parsed.hostname.length > 0
    } catch {
      return false
    }
  }
  return url.startsWith('magnet:?xt=urn:btih:')
}

export function extractLinksFromHtmlOrText(text: string): ExtractedLink[] {
  if (!text || typeof text !== 'string') return []
  const matches = text.match(URL_REGEX)
  if (!matches) return []

  const seen = new Set<string>()
  const result: ExtractedLink[] = []

  for (const match of matches) {
    const trimmed = match.trim().replace(/[.,;!?)\]>]+$/, '')
    if (isDownloadableUrl(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed)
      result.push({ url: trimmed, kind: 'link' })
    }
  }

  return result
}

export function extractLinksFromRange(range: Range): ExtractedLink[] {
  const links: ExtractedLink[] = []
  const seen = new Set<string>()

  // 1. Extract from anchor elements in the fragment
  const fragment = range.cloneContents()
  const anchors = fragment.querySelectorAll('a[href]')
  for (const a of Array.from(anchors)) {
    const href = (a as HTMLAnchorElement).href
    if (href && isDownloadableUrl(href) && !seen.has(href)) {
      seen.add(href)
      const text = a.textContent?.trim()
      links.push({
        url: href,
        ...(text ? { text } : {}),
        kind: 'link',
      })
    }
  }

  // 2. Also extract from plain text in range
  const plainText = range.toString()
  const textLinks = extractLinksFromHtmlOrText(plainText)
  for (const item of textLinks) {
    if (!seen.has(item.url)) {
      seen.add(item.url)
      links.push(item)
    }
  }

  return links
}

let floatingBtn: HTMLElement | null = null

export function removeFloatingButton(): void {
  if (floatingBtn?.parentNode) {
    floatingBtn.parentNode.removeChild(floatingBtn)
  }
  floatingBtn = null
}

export function createFloatingButton(
  x: number,
  y: number,
  links: ExtractedLink[]
): HTMLElement {
  removeFloatingButton()

  const btn = document.createElement('div')
  btn.id = 'karox-floating-download-btn'
  btn.style.position = 'absolute'
  btn.style.zIndex = '2147483647'
  btn.style.left = `${Math.max(10, x)}px`
  btn.style.top = `${Math.max(10, y + 14)}px`
  btn.style.display = 'inline-flex'
  btn.style.alignItems = 'center'
  btn.style.gap = '10px'
  btn.style.height = '40px'
  btn.style.padding = '0 8px 0 16px'
  btn.style.backgroundColor = '#2E6BEA'
  btn.style.color = '#ffffff'
  btn.style.fontSize = '13px'
  btn.style.fontWeight = '700'
  btn.style.fontFamily =
    '"Manrope", "Vazirmatn", system-ui, -apple-system, "Segoe UI", sans-serif'
  btn.style.borderRadius = '999px'
  btn.style.boxShadow = '0 6px 18px rgba(46, 107, 234, 0.38)'
  btn.style.border = '0'
  btn.style.cursor = 'pointer'
  btn.style.userSelect = 'none'
  btn.style.transition = 'background-color 0.15s ease, transform 0.15s ease'

  // Icon SVG
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', '#ffffff')
  svg.setAttribute('stroke-width', '1.8')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.innerHTML = '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'
  btn.appendChild(svg)

  // Label text
  const label = document.createElement('span')
  label.textContent = 'Download with Karox'
  btn.appendChild(label)

  // Circular count badge
  const badge = document.createElement('span')
  badge.textContent = String(links.length)
  badge.style.display = 'grid'
  badge.style.placeItems = 'center'
  badge.style.minWidth = '24px'
  badge.style.height = '24px'
  badge.style.padding = '0 6px'
  badge.style.borderRadius = '999px'
  badge.style.backgroundColor = 'rgba(255, 255, 255, 0.2)'
  badge.style.fontVariantNumeric = 'tabular-nums'
  badge.style.fontSize = '12px'
  btn.appendChild(badge)

  btn.addEventListener('mouseenter', () => {
    btn.style.backgroundColor = '#3A78F5'
  })
  btn.addEventListener('mouseleave', () => {
    btn.style.backgroundColor = '#2E6BEA'
  })

  btn.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })

  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    e.preventDefault()
    const urls = links.map((it) => it.url).join('\n')
    try {
      void navigator.clipboard?.writeText(urls)
    } catch {
      // Best-effort clipboard copy
    }
    try {
      void browser.runtime.sendMessage({
        kind: 'bg.offerLinks',
        payload: {
          origin: 'selection',
          items: links,
          page: { url: location.href, title: document.title },
        },
      })
    } catch {
      // Ignored if extension is context-invalidated
    }
    removeFloatingButton()
  })

  document.body.appendChild(btn)
  floatingBtn = btn
  return btn
}

export function initLinkSelectionListener(): void {
  document.addEventListener('mouseup', (event) => {
    // If click inside the floating button, don't recreate
    if (floatingBtn?.contains(event.target as Node)) {
      return
    }

    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      removeFloatingButton()
      return
    }

    const range = selection.getRangeAt(0)
    const links = extractLinksFromRange(range)

    if (links.length === 0) {
      removeFloatingButton()
      return
    }

    const rect = range.getBoundingClientRect()
    const pageX = window.scrollX + (rect.left + rect.right) / 2 - 80
    const pageY = window.scrollY + rect.bottom

    createFloatingButton(pageX, pageY, links)
  })

  document.addEventListener('mousedown', (event) => {
    if (floatingBtn && !floatingBtn.contains(event.target as Node)) {
      removeFloatingButton()
    }
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      removeFloatingButton()
    }
  })
}
