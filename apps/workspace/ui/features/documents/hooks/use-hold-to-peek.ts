'use client'

import { useEffect, useState } from 'react'

const PEEK_KEY = 'b'

const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** While B is held the sheet shows the revision before in place; letting go shows the new one again (v15). */
export function useHoldToPeek(enabled: boolean): boolean {
  const [peeking, setPeeking] = useState(false)
  useEffect(() => {
    if (!enabled) return
    const down = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== PEEK_KEY || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return
      event.preventDefault()
      setPeeking(true)
    }
    const up = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === PEEK_KEY) setPeeking(false)
    }
    const away = () => setPeeking(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', away)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', away)
      setPeeking(false)
    }
  }, [enabled])
  return enabled && peeking
}
