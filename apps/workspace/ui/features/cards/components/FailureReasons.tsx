import { ClampedText } from './ClampedText'
import type { ProposedChangeResult } from '@/lib/proposals/types'

export function FailureReasons({ results }: { results: readonly ProposedChangeResult[] | null }) {
  const reasons = (results ?? []).flatMap(({ ok, label, reason }) => (ok || !reason ? [] : [{ label, reason }]))
  if (reasons.length === 0) return null
  return (
    <ul className="flex flex-col gap-1" data-testid="proposal-failures">
      {reasons.map(({ label, reason }, index) => (
        <li key={`${label}-${index}`} className="card-caption text-muted-foreground flex flex-col">
          <ClampedText lines={3} className="whitespace-pre-wrap">
            {reason}
          </ClampedText>
        </li>
      ))}
    </ul>
  )
}
