import { useEffect, useRef, type RefObject } from 'react'
import { scrollerOf } from '../../pages/lib/page-view'

const NEAR_PX = 12

function isInView(card: HTMLElement, foot: number): boolean {
  const scroller = scrollerOf(card)
  const bottom = scroller === document.documentElement ? window.innerHeight : Math.min(scroller.getBoundingClientRect().bottom, window.innerHeight)
  return foot <= bottom + NEAR_PX
}

/** What has to be seen of a card: the answer somebody is writing in it with the button that sends it, or all of it. */
const soughtIn = (card: HTMLElement): Element => (card.contains(document.activeElement) && document.activeElement?.closest('[data-composer]')) || card

/** Brings the open card into view each time it is asked for, and keeps its foot there while it grows and while the keyboard takes its part of the view. */
export function useCardInView(
  cardRef: RefObject<HTMLElement | null>,
  { opened, timesSought, isPlaced }: { readonly opened: string | null; readonly timesSought: number; readonly isPlaced: boolean }
): void {
  const brought = useRef<string | null>(null)
  useEffect(() => {
    const asked = opened && `${opened}:${timesSought}`
    if (asked && (!isPlaced || brought.current === asked)) return
    brought.current = asked
    if (asked) cardRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [cardRef, isPlaced, opened, timesSought])

  useEffect(() => {
    const card = cardRef.current
    if (!opened || !card || typeof ResizeObserver === 'undefined') return
    const scroller = scrollerOf(card)
    let [height, room] = [card.offsetHeight, scroller.clientHeight]
    const resized = new ResizeObserver(() => {
      const [before, roomBefore] = [height, room]
      ;[height, room] = [card.offsetHeight, scroller.clientHeight]
      const isWriting = card.contains(document.activeElement)
      const isGrown = height > before && (isWriting || isInView(card, card.getBoundingClientRect().top + before))
      if (isGrown || (isWriting && room < roomBefore)) soughtIn(card).scrollIntoView?.({ block: 'nearest' })
    })
    resized.observe(card)
    resized.observe(scroller)
    return () => resized.disconnect()
  }, [cardRef, opened])
}
