'use client'

import type { JSX } from 'react'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'

/** Escape leaves an untouched edit at once and asks before it drops changed words. */
export function useEditEscape(leave: () => void): { onEscape: (changed: boolean) => void; question: JSX.Element } {
  const guard = useUnsavedEditGuard({ dirty: true, onOpenChange: leave })
  return {
    onEscape: (changed) => {
      if (changed) guard.onOpenChange(false)
      else leave()
    },
    question: guard.question,
  }
}
