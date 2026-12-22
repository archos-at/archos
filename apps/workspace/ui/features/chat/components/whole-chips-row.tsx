'use client'

import { useLayoutEffect, useRef, type JSX, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

const isCut = (chip: HTMLElement): boolean =>
  [chip, ...chip.querySelectorAll<HTMLElement>('*')].some((part) => part.clientWidth > 1 && part.scrollWidth > part.clientWidth + 1)

/** One row of chips, each whole or not there: the ones that wrap under it are clipped and out of the tab order. */
export function WholeChipsRow({
  label,
  onFoldedChange,
  className,
  children,
}: {
  label: string
  onFoldedChange: (folded: number) => void
  className?: string
  children: ReactNode
}): JSX.Element {
  const row = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = row.current
    if (!element) return
    const measure = (): void => {
      const chips = [...element.children] as HTMLElement[]
      const first = chips[0]
      if (!first) return
      element.style.maxHeight = first.offsetHeight > 0 ? `${first.offsetHeight}px` : ''
      const wrapped = chips.map((chip) => chip.offsetTop >= first.offsetTop + first.offsetHeight && chip !== first && first.offsetHeight > 0)
      chips.forEach((chip, index) => chip.toggleAttribute('inert', wrapped[index]))
      const cut = isCut(first)
      element.style.visibility = cut ? 'hidden' : ''
      onFoldedChange(wrapped.filter(Boolean).length + (cut ? 1 : 0))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const chip of element.children) observer.observe(chip)
    return () => observer.disconnect()
  }, [children, onFoldedChange])

  return (
    <div
      ref={row}
      role="list"
      aria-label={label}
      className={cn('relative flex min-w-0 flex-1 flex-wrap gap-1.5 overflow-clip [overflow-clip-margin:3px]', className)}
    >
      {children}
    </div>
  )
}
