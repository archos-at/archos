import { ME } from '@/lib/auth/me'
import type { DecisionBasis } from '@/lib/project-decisions/wire'

export type Decider =
  | { kind: 'unsaid' }
  /** Nobody yet: the sentence is a question. */
  | { kind: 'open' }
  | { kind: 'member'; userId: string; name: string; you: boolean }
  | { kind: 'outside'; name: string }

export const UNSAID: Decider = { kind: 'unsaid' }

interface DeciderFields {
  decidedByUserId?: string
  decidedByName?: string
  basis?: DecisionBasis
}

/** Only somebody without an account needs a word on how the office knows. */
export function deciderFields(decider: Decider, basis: DecisionBasis | null): DeciderFields {
  if (decider.kind === 'member') return { decidedByUserId: decider.you ? ME : decider.userId }
  if (decider.kind !== 'outside') return {}
  const name = decider.name.trim()
  return { ...(name && { decidedByName: name }), ...(name && basis && { basis }) }
}

export const deciderMissing = (decider: Decider): boolean => decider.kind === 'outside' && decider.name.trim() === ''
