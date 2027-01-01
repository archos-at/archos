import { forwardRef } from 'react'
import type { LucideIcon, LucideProps } from 'lucide-react'
import { BRAND_MARK } from '@/lib/brand'

const SHARE_OF_BOX = 0.75

const [left, top, width, height] = BRAND_MARK.viewBox.split(' ').map(Number) as [number, number, number, number]
const side = width / SHARE_OF_BOX
const VIEW_BOX = `${left - (side - width) / 2} ${top - (side - height) / 2} ${side} ${side}`

export const BrandMarkIcon: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(function BrandMarkIcon(
  { size = 24, color = 'currentColor', strokeWidth: _stroke, absoluteStrokeWidth: _absolute, children, ...props },
  ref
) {
  const named = props['aria-label'] !== undefined || props['aria-labelledby'] !== undefined
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={VIEW_BOX}
      fill={color}
      role={named ? 'img' : undefined}
      aria-hidden={named ? undefined : true}
      data-slot="brand-mark"
      {...props}
    >
      <path d={BRAND_MARK.path} />
      {children}
    </svg>
  )
})
