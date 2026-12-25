import type { JSX } from 'react'
import type { DecisionView } from '@/lib/project-decisions/view'
import { unsaidPart } from '../lib/log'

/** A sentence never stands without the part it is about, wherever somebody reads or confirms it. */
export function Statement({ of }: { of: Pick<DecisionView, 'appliesTo' | 'statement'> }): JSX.Element {
  const part = unsaidPart(of)
  return (
    <>
      {part && <span className="mr-1 font-medium">{part}</span>}
      {part && ' '}
      {of.statement}
    </>
  )
}
