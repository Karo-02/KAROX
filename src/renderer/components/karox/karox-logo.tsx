import type { SVGProps } from 'react'

export interface KaroxLogoProps extends SVGProps<SVGSVGElement> {
  size?: number
}

export function KaroxLogo({ size = 24, className, ...props }: KaroxLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      style={{ flex: 'none' }}
      {...props}
    >
      <rect x="1" y="1" width="22" height="22" rx="7" fill="#2E6BEA" />
      <path
        d="M8 6v12M8 13l7-7M11 10l5 8"
        fill="none"
        stroke="#fff"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
