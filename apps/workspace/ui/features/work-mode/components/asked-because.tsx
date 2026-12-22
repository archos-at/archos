'use client'

import type { JSX } from 'react'
import { Hand } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import type { ProposalDecision } from '@/lib/autonomy/wire'
import { useDecisionWords } from '../hooks/use-decision-words'

/** Said only to whoever has safe work done without asking: why this one still waits for them. */
export function AskedBecause({ decision }: { decision: ProposalDecision | null | undefined }): JSX.Element | null {
  const said = useDecisionWords().needsYes(decision?.asks)
  return said ? (
    <FactLine icon={Hand} tone="default" className="text-sm" testId="asked-because">
      {said}
    </FactLine>
  ) : null
}
