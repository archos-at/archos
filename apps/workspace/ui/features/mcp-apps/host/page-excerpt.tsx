'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { CompareAlignment } from '@/lib/documents/revision-compare-types'

export interface PageBox {
  x: number
  y: number
  w: number
  h: number
}

const A_SHEET = Math.SQRT2
const LEAST_SHARE = 0.16
const AIR = 1.5
/** Higher than a line of text, a mark is an area of a drawing: a frame round it, so the drawing stays readable. */
const A_LINE = 0.05

const within = (value: number, most: number): number => Math.min(Math.max(0, value), Math.max(0, most))

/** The part of a sheet around `box` that fills a frame of `frameRatio`, in units where the sheet is `sheetRatio` wide and 1 high. */
export function excerptOf(box: PageBox, sheetRatio: number, frameRatio: number): PageBox {
  const width = Math.max(box.w * AIR, LEAST_SHARE) * sheetRatio
  const height = Math.max(box.h * AIR, LEAST_SHARE)
  const h = Math.min(Math.max(height, width / frameRatio), 1, sheetRatio / frameRatio)
  const w = h * frameRatio
  return {
    x: within((box.x + box.w / 2) * sheetRatio - w / 2, sheetRatio - w),
    y: within(box.y + box.h / 2 - h / 2, 1 - h),
    w,
    h,
  }
}

export function useSheetRatio(src: string | null): number {
  const [ratio, setRatio] = useState(A_SHEET)
  useEffect(() => {
    if (!src) return
    const image = new Image()
    image.onload = () => image.naturalHeight > 0 && setRatio(image.naturalWidth / image.naturalHeight)
    image.src = src
    return () => {
      image.onload = null
    }
  }, [src])
  return ratio
}

interface PageExcerptProps {
  src: string | null
  box: PageBox
  label: string
  frame: number
  alignment?: CompareAlignment | null
  marks?: readonly PageBox[]
  className?: string
  children?: (place: { left: string; top: string }) => ReactNode
}

export function PageExcerpt({ src, box, label, frame, alignment, marks = [], className, children }: PageExcerptProps) {
  const ratio = useSheetRatio(src)
  const view = excerptOf(box, ratio, frame)
  const [a, b, c, d, e, f] = alignment ?? [1, 0, 0, 1, 0, 0]
  const placed = `matrix(${[a, b / ratio, c * ratio, d, e * ratio, f].join(' ')})`
  const percent = (value: number): string => `${value * 100}%`
  return (
    <span className={cn('rounded-control relative block shrink-0 bg-white shadow-sm', className)} style={{ aspectRatio: frame }}>
      {src ? (
        <svg role="img" aria-label={label} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="animate-in fade-in rounded-control block size-full overflow-hidden duration-base motion-reduce:animate-none">
          <image href={src} width={ratio} height={1} preserveAspectRatio="none" transform={placed} />
          {marks.map((mark, index) => (
            <rect
              key={index}
              data-testid="page-mark"
              x={mark.x * ratio}
              y={mark.y}
              width={mark.w * ratio}
              height={mark.h}
              rx={0.002}
              strokeWidth={view.h * 0.008}
              className={cn(
                'animate-in fade-in fill-(--passage-tint) mix-blend-multiply delay-150 fill-mode-backwards duration-deliberate motion-reduce:animate-none',
                mark.h > A_LINE ? 'stroke-(--passage-tint) [fill-opacity:0.12]' : '[fill-opacity:0.4]',
              )}
            />
          ))}
        </svg>
      ) : (
        <span aria-hidden className="bg-muted rounded-control absolute inset-0 animate-skeleton-shimmer motion-reduce:animate-none" />
      )}
      {src && children?.({ left: percent((box.x * ratio + (box.w * ratio) / 2 - view.x) / view.w), top: percent((box.y + box.h / 2 - view.y) / view.h) })}
    </span>
  )
}
