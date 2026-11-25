import type { SVGProps } from 'react'

export type KaroxIconName =
  | 'dl'
  | 'chart'
  | 'queue'
  | 'search'
  | 'sliders'
  | 'min'
  | 'max'
  | 'x'
  | 'inbox'
  | 'clock'
  | 'partial'
  | 'okc'
  | 'zip'
  | 'doc'
  | 'music'
  | 'app'
  | 'video'
  | 'magnet'
  | 'bolt'
  | 'moon'
  | 'plus'
  | 'links'
  | 'play'
  | 'pause'
  | 'stop'
  | 'trash'
  | 'status'
  | 'folder'
  | 'copy'
  | 'history'
  | 'clip'
  | 'link'
  | 'refresh'
  | 'cal'
  | 'gauge'
  | 'up'
  | 'down'
  | 'top'
  | 'bottom'
  | 'chev'
  | 'chevr'
  | 'gear'
  | 'radar'
  | 'tasks'
  | 'image'
  | 'globe'
  | 'filter'
  | 'ext'
  | 'bell'
  | 'file'
  | 'server'
  | 'help'
  | 'archive'

export interface KaroxIconProps extends SVGProps<SVGSVGElement> {
  name: KaroxIconName
  size?: number
}

function renderGlyph(name: KaroxIconName) {
  switch (name) {
    case 'dl':
      return <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    case 'chart':
      return <path d="M4 19V11M10 19V5M16 19v-6M22 19H2" />
    case 'queue':
      return <path d="M4 6h11M4 12h11M4 18h6M16 15l5 3-5 3z" />
    case 'search':
      return (
        <>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4" />
        </>
      )
    case 'sliders':
      return (
        <>
          <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
          <circle cx="15" cy="7" r="2" />
          <circle cx="9" cy="17" r="2" />
        </>
      )
    case 'min':
      return <path d="M5 12h14" />
    case 'max':
      return <rect x="6" y="6" width="12" height="12" rx="2" />
    case 'x':
      return <path d="M6 6l12 12M18 6L6 18" />
    case 'inbox':
      return <path d="M4 13l2-7h12l2 7v5H4zM4 13h5l1 2h4l1-2h5" />
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </>
      )
    case 'partial':
      return (
        <>
          <path d="M21 12a9 9 0 1 1-9-9" />
          <path d="M12 7v5l3 2" />
        </>
      )
    case 'okc':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12.5l3 3 5-6" />
        </>
      )
    case 'zip':
      return (
        <>
          <rect x="3.5" y="4" width="17" height="5" rx="1.5" />
          <path d="M5 9v10h14V9M10 13h4" />
        </>
      )
    case 'doc':
      return <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" />
    case 'music':
      return (
        <>
          <path d="M9 18V6l10-2v12" />
          <circle cx="6.5" cy="18" r="2.5" />
          <circle cx="16.5" cy="16" r="2.5" />
        </>
      )
    case 'app':
      return (
        <>
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <path d="M4 9h16" />
        </>
      )
    case 'video':
      return (
        <>
          <rect x="3" y="6" width="13" height="12" rx="2" />
          <path d="M16 10l5-3v10l-5-3" />
        </>
      )
    case 'magnet':
      return <path d="M6 4v8a6 6 0 0 0 12 0V4M6 8h4M14 8h4" />
    case 'bolt':
      return <path d="M13 3L5 13h6l-1 8 8-10h-6z" />
    case 'moon':
      return <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
    case 'plus':
      return <path d="M12 5v14M5 12h14" />
    case 'links':
      return <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
    case 'play':
      return <path d="M7 5l12 7-12 7z" />
    case 'pause':
      return <path d="M8 5v14M16 5v14" />
    case 'stop':
      return <rect x="6" y="6" width="12" height="12" rx="2" />
    case 'trash':
      return <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    case 'status':
      return (
        <>
          <rect x="4" y="4" width="16" height="16" rx="3" />
          <path d="M8 15v-3M12 15V9M16 15v-5" />
        </>
      )
    case 'folder':
      return (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      )
    case 'copy':
      return (
        <>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h8" />
        </>
      )
    case 'history':
      return (
        <>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5M12 7v5l3 2" />
        </>
      )
    case 'clip':
      return (
        <>
          <rect x="6" y="4" width="12" height="17" rx="2" />
          <path d="M9 4V3h6v1M9 10h6M9 14h4" />
        </>
      )
    case 'link':
      return (
        <>
          <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
          <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
        </>
      )
    case 'refresh':
      return (
        <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />
      )
    case 'cal':
      return (
        <>
          <rect x="3.5" y="5" width="17" height="15" rx="2" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
          <circle cx="15.5" cy="15.5" r="2.5" />
        </>
      )
    case 'gauge':
      return (
        <>
          <path d="M4 16a8 8 0 1 1 16 0" />
          <path d="M12 16l4-5" />
        </>
      )
    case 'up':
      return <path d="M12 19V5M6 11l6-6 6 6" />
    case 'down':
      return <path d="M12 5v14M6 13l6 6 6-6" />
    case 'top':
      return <path d="M5 4h14M12 20V9M7 13l5-5 5 5" />
    case 'bottom':
      return <path d="M5 20h14M12 4v11M7 11l5 5 5-5" />
    case 'chev':
      return <path d="M6 9l6 6 6-6" />
    case 'chevr':
      return <path d="M9 6l6 6-6 6" />
    case 'gear':
      return (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </>
      )
    case 'radar':
      return (
        <>
          <circle cx="12" cy="12" r="2" />
          <path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5" />
        </>
      )
    case 'tasks':
      return <path d="M4 6l2 2 3-3M4 14l2 2 3-3M12 7h8M12 15h8" />
    case 'image':
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="2" />
          <path d="M21 16l-5-5-9 9" />
        </>
      )
    case 'globe':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </>
      )
    case 'filter':
      return <path d="M4 5h16l-6 7v6l-4 2v-8z" />
    case 'ext':
      return (
        <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
      )
    case 'bell':
      return <path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4" />
    case 'file':
      return <path d="M7 3h7l5 5v13H7zM14 3v5h5" />
    case 'server':
      return (
        <>
          <rect x="4" y="4" width="16" height="7" rx="2" />
          <rect x="4" y="13" width="16" height="7" rx="2" />
          <path d="M8 7.5h.01M8 16.5h.01" />
        </>
      )
    case 'help':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" />
        </>
      )
    case 'archive':
      return (
        <>
          <rect x="3" y="4" width="18" height="4" rx="1" />
          <path d="M5 8v11h14V8M10 12h4" />
        </>
      )
  }
}

export function KaroxIcon({
  name,
  size = 16,
  className,
  style,
  ...props
}: KaroxIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={{ width: size, height: size, flex: 'none', ...style }}
      {...props}
    >
      {renderGlyph(name)}
    </svg>
  )
}
