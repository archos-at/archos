'use client'

import { useEffect, useState } from 'react'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { suggestFor } from '@/lib/project-decisions/client'
import type { DecisionSuggestion } from '@/lib/project-decisions/wire'

const PAUSE_MS = 700
const LONG_ENOUGH_TO_MEAN_SOMETHING = 10
const NOTHING: DecisionSuggestion = { folder: null, conflicts: [] }

/** A hint for the sentence as it stands, and none for one that was changed since or got no answer. */
export function useDecisionSuggestion(projectId: string, statement: string): DecisionSuggestion {
  const settled = useDebouncedValue(statement, PAUSE_MS)
  const [found, setFound] = useState({ statement: '', suggestion: NOTHING })
  const asks = settled.length >= LONG_ENOUGH_TO_MEAN_SOMETHING

  useEffect(() => {
    if (!asks) return
    const leaving = new AbortController()
    suggestFor(projectId, settled, leaving.signal).then(
      (suggestion) => {
        if (!leaving.signal.aborted) setFound({ statement: settled, suggestion })
      },
      () => {}
    )
    return () => leaving.abort()
  }, [asks, projectId, settled])

  return found.statement === statement ? found.suggestion : NOTHING
}
