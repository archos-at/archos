'use client'

import { useState } from 'react'
import type { DecisionView } from '@/lib/project-decisions/wire'

type Edits = Partial<Pick<DecisionView, 'statement' | 'topic' | 'appliesTo' | 'reason' | 'decidedOn' | 'basis' | 'teamStatement'>>

const withoutNothing = (edits: Edits): Edits => Object.fromEntries(Object.entries(edits).filter(([, value]) => value !== undefined))

export interface SeenDecision {
  seen: DecisionView
  edits: Edits
  edit: (edits: Edits) => void
  value: <K extends keyof Edits>(field: K) => DecisionView[K]
  /** A write that went through is seen by whoever wrote it. */
  see: (decision: DecisionView) => void
}

/** What a person has before them stays until a refusal says it moved on: then they keep only edits nobody else crossed. */
export function useSeenDecision(now: DecisionView, refused: string | null): SeenDecision {
  const [seen, setSeen] = useState(now)
  const [edits, setEdits] = useState<Edits>({})
  const see = (next: DecisionView): void => {
    setEdits((was) => withoutNothing(Object.fromEntries((Object.keys(was) as (keyof Edits)[]).map((field) => [field, next[field] === seen[field] ? was[field] : undefined]))))
    setSeen(next)
  }
  if (refused !== null && now.revision > seen.revision) see(now)
  return {
    seen,
    edits,
    edit: (more) => setEdits((was) => ({ ...was, ...more })),
    value: (field) => (field in edits ? (edits as DecisionView)[field] : seen[field]),
    see,
  }
}
