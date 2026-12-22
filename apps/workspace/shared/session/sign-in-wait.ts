type Outcome = 'signed-in' | 'postponed'

let waiting: { outcome: Promise<Outcome>; settle: (outcome: Outcome) => void } | null = null
const listeners = new Set<() => void>()

function changed(): void {
  for (const listener of listeners) listener()
}

export function isWaitingForSignIn(): boolean {
  return waiting !== null
}

export function subscribeToSignInWait(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function waitForSignIn(): Promise<Outcome> {
  if (waiting) return waiting.outcome
  let settle: (outcome: Outcome) => void = () => {}
  const outcome = new Promise<Outcome>((resolve) => {
    settle = resolve
  })
  waiting = { outcome, settle }
  changed()
  return outcome
}

export function endSignInWait(outcome: Outcome): void {
  const ended = waiting
  waiting = null
  ended?.settle(outcome)
  changed()
}
