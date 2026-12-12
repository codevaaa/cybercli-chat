import mark from '../../../assets/brand/codic-logo.svg'

const SIZES = { small: 22, large: 48 } as const

export interface BrandMarkProps {
  size?: keyof typeof SIZES
  className?: string
  decorative?: boolean
}

export function BrandMark({ size = 'small', className = '', decorative = false }: BrandMarkProps) {
  return <img src={mark} className={('cx-brandmark ' + className).trim()} width={SIZES[size]} height={SIZES[size]}
    alt={decorative ? '' : 'Codic'} aria-hidden={decorative || undefined} draggable={false} />
}
