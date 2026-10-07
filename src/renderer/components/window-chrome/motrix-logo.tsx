import { ChevronDownIcon } from '@renderer/components/icons'
import { useId } from 'react'

// KAROX wordmark on the 62 x 14 grid of build/brand/karox-wordmark.svg. The K
// carries the brand gradient (deeper stops on light surfaces for contrast);
// the remaining letters follow the foreground colour.
const K_PATH = 'M1.1 1.1V12.9M9.79 1.1L3.19 7L9.79 12.9'
const AROX_PATH =
  'M14.24 12.9L18.94 1.1L23.64 12.9M28.18 12.9V1.1H31.28A2.95 2.95 0 0 1 31.28 7H28.18M30.68 7L33.78 12.9M38.76 7A5.1 5.9 0 1 0 48.96 7A5.1 5.9 0 1 0 38.76 7ZM53.5 1.1L60.9 12.9M60.9 1.1L53.5 12.9'

export function MotrixLogo() {
  const gradientId = `${useId()}-karox-accent`
  return (
    <>
      <svg
        aria-hidden="true"
        data-slot="motrix-menu-logo"
        viewBox="0 0 62 14"
        className="h-2.5 w-11 shrink-0 text-foreground"
        fill="none"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <defs>
          <linearGradient
            id={gradientId}
            x1="0"
            y1="0"
            x2="10"
            y2="14"
            gradientUnits="userSpaceOnUse"
          >
            <stop
              offset="0"
              className="[stop-color:#1F6FEB] dark:[stop-color:#2F80FF]"
            />
            <stop
              offset="1"
              className="[stop-color:#0E9FB4] dark:[stop-color:#3CF0D8]"
            />
          </linearGradient>
        </defs>
        <path d={K_PATH} stroke={`url(#${gradientId})`} />
        <path d={AROX_PATH} stroke="currentColor" />
      </svg>
      <ChevronDownIcon aria-hidden="true" className="size-3 shrink-0" />
    </>
  )
}
