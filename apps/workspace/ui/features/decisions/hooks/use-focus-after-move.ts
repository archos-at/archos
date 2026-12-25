'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { DecisionView } from '@/lib/project-decisions/view'

/** A sentence that moves to another place in the list loses the focus. This gives it back to its menu. */
export function useFocusAfterMove(decisions: readonly DecisionView[]): (decision: DecisionView) => void {
  const moving = useRef<string | null>(null)
  useEffect(() => {
    const id = moving.current
    moving.current = null
    if (id === null || document.activeElement !== document.body) return
    document.querySelector<HTMLElement>(`[data-decision="${CSS.escape(id)}"] [data-attr="decision-menu"]`)?.focus()
  }, [decisions])
  return useCallback((decision) => {
    moving.current = decision.id
  }, [])
}
