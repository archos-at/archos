import { ME } from '@/lib/auth/me'

export type Decider =
  | { kind: 'unsaid' }
  /** Nobody yet: the sentence is a question. */
  | { kind: 'open' }
  | { kind: 'member'; userId: string; name: string; you: boolean }
  | { kind: 'outside'; name: string }

export const UNSAID: Decider = { kind: 'unsaid' }
export const MYSELF = { userId: ME, name: '', email: null, you: true }

interface DeciderFields {
  decidedByUserId?: string
  decidedByName?: string
}

export function deciderFields(decider: Decider): DeciderFields {
  if (decider.kind === 'member') return { decidedByUserId: decider.you ? ME : decider.userId }
  if (decider.kind !== 'outside') return {}
  const name = decider.name.trim()
  return name ? { decidedByName: name } : {}
}

/** Whose yes it takes, as a key under `record`. Whoever leads speaks for everybody without an account. */
export function holdsWhen(decider: Decider, leads: boolean): 'holdsNow' | 'holdsOnceYes' | 'holdsOnceLead' {
  if (decider.kind === 'member') return decider.you ? 'holdsNow' : 'holdsOnceYes'
  return leads ? 'holdsNow' : 'holdsOnceLead'
}

export const deciderMissing = (decider: Decider): boolean => decider.kind === 'outside' && decider.name.trim() === ''
