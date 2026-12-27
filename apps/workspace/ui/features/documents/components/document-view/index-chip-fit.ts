'use client'

import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

const WELL = '[data-testid="file-preview-well"]'
const SCROLL = '[data-testid="pdf-scroll"]'

const CHIP_MAX_PX = 512
const STAGE_INSET_PX = 24
const SPARE_PX = 8

const overflows = (chip: HTMLElement): boolean => chip.scrollWidth > chip.clientWidth + 1

const roomOf = (chip: HTMLElement): number => {
  const stage = chip.closest<HTMLElement>('[class~="@container"]')
  return stage ? Math.min(CHIP_MAX_PX, stage.clientWidth - STAGE_INSET_PX) : 0
}

const paperUnder = (chip: HTMLElement, scroll: HTMLElement | null): boolean => {
  if (!scroll) return false
  const own = chip.getBoundingClientRect()
  const x = own.left + own.width / 2
  const y = own.top + own.height / 2
  return Array.from(scroll.querySelectorAll<HTMLElement>('[data-page]')).some((page) => {
    const sheet = page.getBoundingClientRect()
    return sheet.width > 0 && x >= sheet.left && x <= sheet.right && y >= sheet.top && y <= sheet.bottom
  })
}

/** Whether the sheet and scale fit beside the Index (they drop whole, never cut), and whether the chip lies on the plan's paper. */
export function useChipFit(
  chipRef: RefObject<HTMLElement | null>,
  leadRef: RefObject<HTMLElement | null>,
  words: string
): { leadShown: boolean; onPaper: boolean } {
  const [fit, setFit] = useState({ words, leadShown: true })
  const [onPaper, setOnPaper] = useState(false)
  const needed = useRef(0)
  if (fit.words !== words) setFit({ words, leadShown: true })
  const leadShown = fit.words === words ? fit.leadShown : true
  useLayoutEffect(() => {
    const chip = chipRef.current
    if (!chip) return
    const well = chip.closest<HTMLElement>(WELL)
    const scroll = well?.querySelector<HTMLElement>(SCROLL) ?? null
    let frame = 0
    const check = () => {
      frame = 0
      if (leadRef.current && leadShown && overflows(chip)) {
        needed.current = chip.scrollWidth
        setFit({ words, leadShown: false })
      } else if (!leadShown && needed.current > 0 && needed.current + SPARE_PX <= roomOf(chip)) {
        setFit({ words, leadShown: true })
      }
      setOnPaper(paperUnder(chip, scroll))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check)
    }
    check()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    if (well) observer?.observe(well)
    if (scroll?.firstElementChild) observer?.observe(scroll.firstElementChild)
    scroll?.addEventListener('scroll', schedule, { passive: true })
    return () => {
      observer?.disconnect()
      scroll?.removeEventListener('scroll', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [chipRef, leadRef, words, leadShown])
  return { leadShown, onPaper }
}
