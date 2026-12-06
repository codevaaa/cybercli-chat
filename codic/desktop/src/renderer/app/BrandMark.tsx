import { useId } from 'react'

const SIZES = { small: 20, large: 44 } as const

export interface BrandMarkProps {
  size?: keyof typeof SIZES
  className?: string
  /** Hide from assistive tech when a visible "Codic" wordmark sits beside it. */
  decorative?: boolean
}

/**
 * The shared Codic brand mark: an open terracotta ring with a violet node on a
 * graphite tile. Kept in sync with assets/brand/codic-logo.svg (the icon source).
 */
export function BrandMark({ size = 'small', className, decorative = false }: BrandMarkProps) {
  const gradientId = useId()
  const dim = SIZES[size]
  return (
    <svg className={className ? `cx-brandmark ${className}` : 'cx-brandmark'} width={dim} height={dim} viewBox="0 0 256 256"
      role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : 'Codic'} aria-hidden={decorative || undefined} focusable="false">
      {!decorative && <title>Codic</title>}
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1c1e16" />
          <stop offset="1" stopColor="#0e0f0a" />
        </linearGradient>
      </defs>
      <rect x="16" y="16" width="224" height="224" rx="56" fill={`url(#${gradientId})`} stroke="#2c3126" strokeWidth="3" />
      <rect x="24" y="24" width="208" height="208" rx="48" fill="none" stroke="#20241c" strokeWidth="2" />
      <path d="M174.84 75.98 A70 70 0 1 0 174.84 180.02" fill="none" stroke="#d97757" strokeWidth="28" strokeLinecap="round" />
      <rect x="154" y="106" width="44" height="44" rx="14" fill="#6c5ce7" />
    </svg>
  )
}
