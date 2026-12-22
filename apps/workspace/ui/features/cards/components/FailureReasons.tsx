'use client'

import type { ProposedChangeResult } from '@/lib/proposals/types'

export function FailureReasons({ results }: { results: readonly ProposedChangeResult[] | null }) {
  const reasons = (results ?? []).filter((result) => !result.ok && result.reason)
  if (reasons.length === 0) return null
  return (
    <ul className="flex flex-col gap-1" data-testid="proposal-failures">
      {reasons.map((result, index) => (
        <li key={`${result.label}-${index}`} className="card-caption text-muted-foreground">
          {result.reason}
        </li>
      ))}
    </ul>
  )
}
