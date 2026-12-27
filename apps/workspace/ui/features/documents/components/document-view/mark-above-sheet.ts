'use client'

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

const STAGE = '[data-testid="pdf-scroll"]'
const PIN_ROOM = { above: 40, below: 12, beside: 28 }

export interface MarkOnStage {
  key: string
  page: number
  x: number
  y: number
}

interface View {
  left: number
  top: number
  stageWidth: number
  pageWidth: number
}

const GESTURES = ['pointerdown', 'touchmove', 'wheel', 'keydown'] as const

const pageOf = (stage: HTMLElement, page: number): HTMLElement | null => stage.querySelector<HTMLElement>(`[data-page="${page}"]`)

const scrollBy = (at: number, start: number, end: number, room: { before: number; after: number }): number =>
  at - room.before >= start && at + room.after <= end ? 0 : at - (room.before - room.after) / 2 - (start + end) / 2

/** While a sheet lies over the stage's foot, the mark it is about stays in the free part; when the sheet goes, the view from before is back, unless the reader has moved the plan. */
export function useMarkAboveSheet({ well, foot, mark }: { well: HTMLElement | null; foot: number; mark: MarkOnStage | null }): void {
  const before = useRef<(View & { page: number }) | null>(null)
  const reader = useRef({ touching: false, moved: false, away: false })
  const latest = useRef({ foot, mark })
  const key = mark?.key ?? null

  const outOfView = useCallback((stage: HTMLElement): { left: number; top: number } | null => {
    const { foot, mark } = latest.current
    const page = mark && pageOf(stage, mark.page)
    if (!mark || !page || foot <= 0) return null
    const frame = stage.getBoundingClientRect()
    const sheet = page.getBoundingClientRect()
    const left = scrollBy(sheet.left + mark.x * sheet.width, frame.left, frame.right, { before: PIN_ROOM.beside, after: PIN_ROOM.beside })
    const top = scrollBy(sheet.top + mark.y * sheet.height, frame.top, frame.bottom - foot, { before: PIN_ROOM.above, after: PIN_ROOM.below })
    return left !== 0 || top !== 0 ? { left, top } : null
  }, [])

  const reveal = useCallback(() => {
    const stage = well?.querySelector<HTMLElement>(STAGE)
    if (!stage || reader.current.away) return
    reader.current.touching = false
    const by = outOfView(stage)
    if (by) stage.scrollTo({ left: stage.scrollLeft + by.left, top: stage.scrollTop + by.top, behavior: 'instant' })
  }, [well, outOfView])

  useLayoutEffect(() => {
    latest.current = { foot, mark }
  })

  useLayoutEffect(() => {
    const stage = well?.querySelector<HTMLElement>(STAGE)
    if (!stage) return
    reader.current.touching = false
    reader.current.away = false
    if (key === null || !latest.current.mark) return
    const { page } = latest.current.mark
    before.current ??= {
      page,
      left: stage.scrollLeft,
      top: stage.scrollTop,
      stageWidth: stage.clientWidth,
      pageWidth: pageOf(stage, page)?.offsetWidth ?? 0,
    }
  }, [well, key])

  useLayoutEffect(() => {
    if (key !== null && foot > 0) {
      reveal()
      const later = requestAnimationFrame(reveal)
      return () => cancelAnimationFrame(later)
    }
    const view = before.current
    const stage = well?.querySelector<HTMLElement>(STAGE)
    if (key !== null || foot > 0 || !view || !stage) return
    before.current = null
    const { moved } = reader.current
    reader.current = { touching: false, moved: false, away: false }
    const pageWidth = pageOf(stage, view.page)?.offsetWidth ?? 0
    const same = stage.clientWidth === view.stageWidth && pageWidth === view.pageWidth
    if (moved || (!same && pageWidth > stage.clientWidth)) return
    stage.scrollTo({ left: view.left, top: view.top, behavior: 'instant' })
  }, [well, key, foot, reveal])

  useEffect(() => {
    const stage = well?.querySelector<HTMLElement>(STAGE)
    if (!stage || key === null) return
    const touched = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-review-card]')) return
      reader.current.touching = true
    }
    const scrolled = () => {
      if (!reader.current.touching) return
      reader.current.moved = true
      reader.current.away = outOfView(stage) !== null
    }
    for (const gesture of GESTURES) stage.addEventListener(gesture, touched, { passive: true })
    stage.addEventListener('scroll', scrolled, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => reveal())
    observer?.observe(stage)
    return () => {
      for (const gesture of GESTURES) stage.removeEventListener(gesture, touched)
      stage.removeEventListener('scroll', scrolled)
      observer?.disconnect()
    }
  }, [well, key, outOfView, reveal])
}
