const listeners = new Set<() => void>()

export function onSignOut(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function announceSignOut(): void {
  for (const listener of listeners) listener()
}
