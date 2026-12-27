'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { backLandsOn } from '@/lib/navigation/history-step'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { nothingAwaited, standOn, stepBefore, usePageTrail } from '../stores/page-trail'

const LONGEST_WAIT_MS = 10_000
const TAKING_OVER = ['pointerdown', 'wheel', 'keydown', 'touchstart'] as const

export interface CameFrom {
  readonly id: string
  readonly title: string
  readonly goBack: () => void
}

/** The page a link led here from, and the way back to where its reader stood. */
export function useCameFrom(fileId: string | null): CameFrom | null {
  const router = useRouter()
  const inChat = Boolean(usePathname()?.includes('/chat'))
  const step = usePageTrail((trail) => stepBefore(trail, fileId))
  const goBack = useStableCallback(() => {
    if (!step) return
    if (inChat) useFilePreviewStore.getState().open(step.from, step.mode, step.context)
    else if (backLandsOn(step.address)) router.back()
    else router.replace(step.address, { scroll: false })
  })
  return step && { id: step.from.id, title: step.title, goBack }
}

/** Puts a page one has come back to where its reader left it, while it still grows to its length and until they move it themselves. */
export function useReturnToPlace(view: HTMLElement | null, pageId: string): void {
  useEffect(() => (view ? standOn(pageId, () => view.scrollTop) : undefined), [view, pageId])
  useEffect(() => {
    const { returnTo } = usePageTrail.getState()
    const content = view?.firstElementChild
    if (!view || !content || returnTo?.id !== pageId) return
    const grown = new ResizeObserver(() => {
      view.scrollTop = returnTo.top
    })
    const listening = new AbortController()
    const leave = (): void => {
      grown.disconnect()
      listening.abort()
    }
    const taken = (): void => {
      leave()
      usePageTrail.setState({ returnTo: null })
    }
    grown.observe(content)
    for (const move of TAKING_OVER) view.addEventListener(move, taken, { capture: true, passive: true, signal: listening.signal })
    return leave
  }, [view, pageId])
}

/** Whether a link was followed whose page is not here yet. */
export function useAwaitsPage(): boolean {
  const awaited = usePageTrail((trail) => trail.awaited)
  useEffect(() => {
    if (awaited === null) return
    const waiting = window.setTimeout(nothingAwaited, LONGEST_WAIT_MS)
    return () => window.clearTimeout(waiting)
  }, [awaited])
  return awaited !== null
}
