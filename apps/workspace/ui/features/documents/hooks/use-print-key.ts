'use client'

import { useEffect, useRef, type RefObject } from 'react'

export function isPrintKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): boolean {
  return (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'p'
}

/** With a file in front of the reader, the print key means the file and not the window around it. */
export function usePrintKey(root: RefObject<HTMLElement | null>, print: (() => void) | undefined): void {
  const latest = useRef(print)
  latest.current = print
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const run = latest.current
      if (!run || event.defaultPrevented || !isPrintKey(event)) return
      const { target } = event
      if (target !== document.body && !(target instanceof Node && root.current?.contains(target))) return
      event.preventDefault()
      if (!event.repeat) run()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [root])
}
