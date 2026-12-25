import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'

/** How soon after one document left its place another has to come there to take over from it. */
const TAKES_OVER_WITHIN_MS = 900

/** The frames that hold a document now, and since when each is out of sight: null while it is seen. */
const frames = new Map<HTMLElement, { goneSince: number | null }>()
let left: { picture: HTMLCanvasElement; at: number } | null = null

const isRecent = (at: number): boolean => performance.now() - at < TAKES_OVER_WITHIN_MS
const wasJustSeen = ({ goneSince }: { goneSince: number | null }): boolean => goneSince === null || isRecent(goneSince)

/** The pages as they stand in the frame at this moment, on one sheet of its size. */
function pictureOf(frame: HTMLElement): HTMLCanvasElement | null {
  const room = frame.getBoundingClientRect()
  if (room.width < 1 || room.height < 1) return null
  const picture = document.createElement('canvas')
  const density = window.devicePixelRatio || 1
  picture.width = Math.round(room.width * density)
  picture.height = Math.round(room.height * density)
  const ink = picture.getContext('2d')
  if (!ink) return null
  let holdsPage = false
  for (const canvas of frame.querySelectorAll<HTMLCanvasElement>('[data-page] canvas')) {
    const at = canvas.getBoundingClientRect()
    if (canvas.width === 0 || at.bottom <= room.top || at.top >= room.bottom) continue
    ink.drawImage(canvas, (at.left - room.left) * density, (at.top - room.top) * density, at.width * density, at.height * density)
    holdsPage = true
  }
  return holdsPage ? picture : null
}

function pageBefore(): HTMLCanvasElement | null {
  for (const [frame, sight] of frames) {
    const picture = wasJustSeen(sight) ? pictureOf(frame) : null
    if (picture) return picture
  }
  return left && isRecent(left.at) ? left.picture : null
}

export interface LingeringPage {
  hold: (node: HTMLElement | null) => void
  lingers: boolean
}

function usePageBefore(takesOver: boolean): LingeringPage & { picture: HTMLCanvasElement | null } {
  const [picture] = useState(() => (takesOver ? pageBefore() : null))
  const hold = useCallback(
    (node: HTMLElement | null) => {
      if (!node || !picture || picture.parentElement === node) return
      picture.style.cssText = 'width:100%;height:auto'
      node.append(picture)
    },
    [picture],
  )
  return { picture, hold, lingers: picture !== null }
}

/** The page that stood here before stays until the one that was asked for can take its place, so going from source to source never empties the view. */
export function useLingeringPage(frame: RefObject<HTMLElement | null>, { takesOver }: { takesOver: boolean }): LingeringPage {
  const before = usePageBefore(takesOver)
  useLayoutEffect(() => {
    const node = frame.current
    if (!node) return
    const sight = { goneSince: null as number | null }
    frames.set(node, sight)
    const eye = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      sight.goneSince = entry?.isIntersecting ? null : performance.now()
    })
    eye?.observe(node)
    return () => {
      eye?.disconnect()
      frames.delete(node)
      const picture = wasJustSeen(sight) ? pictureOf(node) : null
      if (picture) left = { picture, at: performance.now() }
    }
  }, [frame])
  return before
}

/** The page that stood here before, kept in view and handed on to the document that opens here next. */
export function useCarriedPage({ takesOver }: { takesOver: boolean }): LingeringPage {
  const before = usePageBefore(takesOver)
  const { picture } = before
  useLayoutEffect(() => {
    if (!picture) return
    return () => {
      left = { picture, at: performance.now() }
    }
  }, [picture])
  return before
}
