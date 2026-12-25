'use client'

import { useEffect, useMemo, useState, type RefObject } from 'react'
import { inkSums, sheetInk, type InkSums, type SheetInk } from '@/components/place-marks'
import type { Share } from '../lib/plan-tag-layout'

const SAMPLE_WIDTH = 1000
const UNREADABLE_AFTER_MS = 1500
/** As good as solid ink: a dot stands on it only where nothing else is left. */
const COVERED = 1

function sample(canvas: HTMLCanvasElement): InkSums | null {
  if (canvas.width === 0 || canvas.height === 0) return null
  const small = document.createElement('canvas')
  small.width = Math.min(SAMPLE_WIDTH, canvas.width)
  small.height = Math.max(1, Math.round((small.width * canvas.height) / canvas.width))
  const context = small.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, small.width, small.height)
  context.drawImage(canvas, 0, 0, small.width, small.height)
  return inkSums(context.getImageData(0, 0, small.width, small.height))
}

/** What the page shows where, read once from its drawn canvas, with what `taken` covers on top of it. A page that cannot be read counts as bare. */
export function usePageInk(
  anchor: RefObject<HTMLElement | null>,
  { wanted, taken, aspect }: { wanted: boolean; taken: readonly Share[]; aspect: number }
): { ink: SheetInk; read: boolean } {
  const [sums, setSums] = useState<InkSums | null>(null)
  const [read, setRead] = useState(false)

  useEffect(() => {
    const sheet = anchor.current?.closest('[data-page]')
    if (!wanted || read || !sheet) return
    const settle = (found: InkSums | null) => {
      setSums(found)
      setRead(true)
    }
    const look = (): boolean => {
      const canvas = sheet.querySelector('canvas')
      const found = canvas && sample(canvas)
      if (found) settle(found)
      return Boolean(found)
    }
    if (look()) return
    const watch = new MutationObserver(() => {
      if (look()) watch.disconnect()
    })
    watch.observe(sheet, { childList: true, subtree: true })
    const giveUp = window.setTimeout(() => settle(null), UNREADABLE_AFTER_MS)
    return () => {
      watch.disconnect()
      window.clearTimeout(giveUp)
    }
  }, [anchor, wanted, read])

  const ink = useMemo((): SheetInk => {
    const drawn = sheetInk(sums)
    return (centre, half, sheetWidth) => {
      const height = sheetWidth * aspect
      const covered = taken.some(
        ({ x, y, w, h }) =>
          centre.x + half > x * sheetWidth &&
          centre.x - half < (x + w) * sheetWidth &&
          centre.y + half > y * height &&
          centre.y - half < (y + h) * height
      )
      return covered ? COVERED : drawn(centre, half, sheetWidth)
    }
  }, [sums, taken, aspect])
  return { ink, read }
}
