'use client'

import { useCallback, useLayoutEffect, useRef, useState, type FC, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { prefersReducedMotion } from '@/components/motion'
import { cn } from '@/lib/utils'

const EDGE_PX = 40
/** How much of the shelf a press on its edge moves on, so the last card seen stays in view as the first. */
const PAGE_SHARE = 0.8

const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth')

/** Brings a card into the open part of its shelf, without moving the page. */
export function revealOnShelf(card: HTMLElement | null): void {
  const shelf = card?.closest<HTMLElement>('[data-card-shelf]')
  if (!card || !shelf || shelf.scrollWidth <= shelf.clientWidth) return
  const [at, room] = [card.getBoundingClientRect(), shelf.getBoundingClientRect()]
  const before = at.left - room.left - EDGE_PX
  const beyond = at.right - room.right + EDGE_PX
  if (before < 0) shelf.scrollBy({ left: before, behavior: scrollBehavior() })
  else if (beyond > 0) shelf.scrollBy({ left: beyond, behavior: scrollBehavior() })
}

/** One row of cards of a fixed size. A narrower chat covers the end of the row instead of rearranging it; the rest is a swipe or a press away. */
export const CardShelf: FC<{ label: string; previousLabel: string; nextLabel: string; count: number; className?: string; children: ReactNode }> = ({ label, previousLabel, nextLabel, count, className, children }) => {
  const shelf = useRef<HTMLUListElement | null>(null)
  const [hidden, setHidden] = useState({ before: false, beyond: false })
  const look = useCallback(() => {
    const node = shelf.current
    if (!node) return
    const before = node.scrollLeft > 1
    const beyond = node.scrollLeft + node.clientWidth < node.scrollWidth - 1
    setHidden((known) => (known.before === before && known.beyond === beyond ? known : { before, beyond }))
  }, [])
  useLayoutEffect(() => {
    const node = shelf.current
    look()
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(look)
    observer.observe(node)
    return () => observer.disconnect()
  }, [look, count])
  const page = (by: 1 | -1): void => shelf.current?.scrollBy({ left: by * shelf.current.clientWidth * PAGE_SHARE, behavior: scrollBehavior() })
  return (
    <div className="group/shelf relative -mx-2.5">
      <ul
        ref={shelf}
        aria-label={label}
        data-card-shelf
        onScroll={look}
        className={cn('relative flex snap-x scroll-px-2.5 gap-2 overflow-x-auto overscroll-x-contain px-2.5 py-1 -my-1 [scrollbar-width:none]', className)}
        style={{ maskImage: `linear-gradient(to right, ${hidden.before ? 'transparent' : 'black'}, black ${EDGE_PX}px, black calc(100% - ${EDGE_PX}px), ${hidden.beyond ? 'transparent' : 'black'})` }}
      >
        {children}
      </ul>
      {hidden.before && <EdgeButton side="left" label={previousLabel} onPress={() => page(-1)} />}
      {hidden.beyond && <EdgeButton side="right" label={nextLabel} onPress={() => page(1)} />}
    </div>
  )
}

const EdgeButton: FC<{ side: 'left' | 'right'; label: string; onPress: () => void }> = ({ side, label, onPress }) => {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      data-attr={`source-tray-${side === 'left' ? 'previous' : 'next'}`}
      onClick={onPress}
      className={cn(
        'bg-card border-base text-muted-foreground hover:text-foreground animate-in fade-in-0 duration-quick absolute top-1/2 z-[1] flex size-7 -translate-y-1/2 items-center justify-center rounded-full border shadow-sm transition-colors ease-out motion-reduce:animate-none pointer-coarse:hidden',
        side === 'left' ? 'left-1.5' : 'right-1.5',
      )}
    >
      <Icon aria-hidden className="size-4" />
    </button>
  )
}
