'use client'

import { useEffect, useRef } from 'react'
import { typing } from '@/components/ui/typing-target'

export function usePasteShortcut(paste: (() => void) | undefined): void {
  const latest = useRef(paste)
  latest.current = paste
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const run = latest.current
      if (!run || event.defaultPrevented || typing(event.target)) return
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'v') return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      event.preventDefault()
      run()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])
}
