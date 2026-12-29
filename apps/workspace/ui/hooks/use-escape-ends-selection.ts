'use client'

import { useEffect } from 'react'
import { typing } from '@/components/ui/typing-target'
import { useStableCallback } from './use-stable-callback'

const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"]'

/** `end` is given only while something is picked. Escape counts wherever focus went, unless something nearer took it. */
export function useEscapeEndsSelection(end: (() => void) | undefined): void {
  const picking = end !== undefined
  const run = useStableCallback(() => end?.())
  useEffect(() => {
    if (!picking) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.cancelBubble || typing(event.target)) return
      if (document.querySelector(OVERLAY)) return
      event.preventDefault()
      run()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [picking, run])
}
