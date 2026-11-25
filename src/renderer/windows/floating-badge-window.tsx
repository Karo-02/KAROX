import { KaroxIcon } from '@renderer/components/karox/karox-icon'
import { transport } from '@renderer/lib/transport'
import { Commands } from '@shared/protocol/commands'
import { Events } from '@shared/protocol/events'
import { Queries } from '@shared/protocol/queries'
import { useEffect, useState } from 'react'

export function FloatingBadgeWindow() {
  const [count, setCount] = useState<number>(0)
  const [isHovered, setIsHovered] = useState<boolean>(false)

  useEffect(() => {
    void transport
      .invoke(Queries.GetAccumulatedLinks)
      .then((links: unknown) => {
        if (Array.isArray(links)) {
          setCount(links.length)
        }
      })
      .catch(() => {})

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
      className="flex h-screen w-screen items-center justify-center bg-transparent p-1 select-none"
      style={
        {
          WebkitAppRegion: 'no-drag',
          fontFamily: 'var(--kx-sans)',
        } as React.CSSProperties
      }
    >
      <section
        aria-label="Link accumulator badge"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className="inline-flex h-[44px] cursor-pointer items-center gap-2.5 rounded-full px-1.5 transition-all duration-150"
        style={{
          background: 'var(--kx-panel)',
          color: 'var(--kx-text)',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.35), var(--kx-hi)',
        }}
      >
        <button
          type="button"
          onClick={handleClick}
          className="flex cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 outline-none"
          style={{ color: 'inherit' }}
        >
          <span
            className="grid size-8 shrink-0 place-items-center rounded-full transition-colors duration-150"
            style={{
              background: isHovered ? 'var(--kx-p-bg)' : 'var(--kx-panel3)',
              color: isHovered ? '#ffffff' : 'var(--kx-text)',
            }}
          >
            <KaroxIcon name={isHovered ? 'dl' : 'link'} size={16} />
          </span>

          {isHovered ? (
            <>
              <span
                className="text-[13px] font-semibold"
                style={{ color: 'var(--kx-text)' }}
              >
                Download all
              </span>
              <span className="kx-num pe-2.5 text-[16px] font-bold">
                {count}
              </span>
            </>
          ) : (
            <>
              <span className="kx-num text-[16px] font-bold">{count}</span>
              <span
                className="pe-0.5 text-[13px] font-semibold"
                style={{ color: 'var(--kx-text2)' }}
              >
                {count === 1 ? 'link copied' : 'links copied'}
              </span>
            </>
          )}
        </button>

        {!isHovered && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Clear links"
            title="Clear links"
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent transition-colors hover:bg-[var(--kx-panel2)]"
            style={{ color: 'var(--kx-muted)' }}
          >
            <KaroxIcon name="x" size={14} />
          </button>
        )}
      </section>
    </div>
  )
}
