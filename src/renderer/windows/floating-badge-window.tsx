import { CloseIcon, DownloadIcon } from '@renderer/components/icons'
import { transport } from '@renderer/lib/transport'
import { cn } from '@renderer/lib/utils'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import { useEffect, useState } from 'react'

export function FloatingBadgeWindow() {
  const [count, setCount] = useState<number>(0)
  const [isHovered, setIsHovered] = useState<boolean>(false)

  useEffect(() => {
    // Initial fetch
    void transport
      .invoke(Queries.GetAccumulatedLinks)
      .then((links: unknown) => {
        if (Array.isArray(links)) {
          setCount(links.length)
        }
      })
      .catch(() => {})

    // Real-time updates
    const handleUpdate = (payload: unknown) => {
      const data = payload as { count?: number }
      if (typeof data?.count === 'number') {
        setCount(data.count)
      }
    }

    transport.on(Events.LinkAccumulatorUpdated, handleUpdate)
    return () => {
      transport.off(Events.LinkAccumulatorUpdated, handleUpdate)
    }
  }, [])

  const handleClick = () => {
    void transport.invoke(Commands.OpenBatchDownload)
  }

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation()
    void transport.invoke(Commands.DismissLinkAccumulator)
  }

  if (count <= 0) return null

  return (
    <div
      className="flex h-screen w-screen items-center justify-center bg-transparent select-none p-1"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
    >
      <section
        aria-label="Link accumulator badge"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={cn(
          'group relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-full transition-all duration-200 shadow-xl border',
          isHovered
            ? 'bg-sky-950/90 border-sky-400/80 shadow-[0_0_20px_rgba(56,189,248,0.45)] scale-102'
            : 'bg-zinc-950/90 border-zinc-800/80 shadow-black/60'
        )}
      >
        {/* Main Clickable Area */}
        <button
          type="button"
          onClick={handleClick}
          className="flex items-center gap-2 cursor-pointer outline-none text-start bg-transparent border-0 p-0"
        >
          {/* Dynamic Icon */}
          <div className="flex items-center justify-center shrink-0">
            {isHovered ? (
              <div className="flex items-center justify-center size-6 rounded-full bg-sky-500/20 text-sky-400 animate-pulse">
                <DownloadIcon className="size-4 text-sky-400" />
              </div>
            ) : (
              <div className="flex items-center justify-center size-6 rounded-full bg-zinc-800 text-sky-400">
                <svg
                  aria-label="Links"
                  role="img"
                  className="size-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <title>Links</title>
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
              </div>
            )}
          </div>

          {/* Text / Counter */}
          <div className="flex items-center gap-1.5 text-xs font-medium">
            {isHovered ? (
              <span className="text-sky-300 font-semibold tracking-wide">
                دانلود همه ({count})
              </span>
            ) : (
              <>
                <span className="font-bold text-foreground font-mono text-sm">
                  {count}
                </span>
                <span className="text-muted-foreground text-[11px]">
                  لینک کپی‌شده
                </span>
              </>
            )}
          </div>
        </button>

        {/* Dismiss Button */}
        <button
          type="button"
          onClick={handleDismiss}
          className="ms-1 p-0.5 rounded-full text-muted-foreground/60 hover:text-foreground hover:bg-zinc-800/80 transition-colors"
          title="بستن"
        >
          <CloseIcon className="size-3" />
        </button>
      </section>
    </div>
  )
}
