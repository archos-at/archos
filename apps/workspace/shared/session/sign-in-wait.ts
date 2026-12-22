type Outcome = 'signed-in' | 'postponed'
export type SignInWait = 'none' | 'asking' | 'postponed'

let asking: { outcome: Promise<Outcome>; settle: (outcome: Outcome) => void } | null = null
let postponedAt: number | null = null
const listeners = new Set<() => void>()

function changed(): void {
  for (const listener of listeners) listener()
}

export function signInWait(): SignInWait {
  if (asking) return 'asking'
  return postponedAt === null ? 'none' : 'postponed'
}

export function subscribeToSignInWait(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function mayAskToSignIn({ actedAt, unlessPostponed }: { actedAt: number | null; unlessPostponed: boolean }): boolean {
  if (asking) return true
  if (postponedAt === null) return unlessPostponed
  return actedAt !== null && actedAt > postponedAt
}

export function waitForSignIn(): Promise<Outcome> {
  if (asking) return asking.outcome
  let settle: (outcome: Outcome) => void = () => {}
  const outcome = new Promise<Outcome>((resolve) => {
    settle = resolve
  })
  asking = { outcome, settle }
  changed()
  return outcome
}

export function endSignInWait(outcome: Outcome): void {
  const ended = asking
  asking = null
  postponedAt = outcome === 'postponed' ? performance.now() : null
  ended?.settle(outcome)
  changed()
}
