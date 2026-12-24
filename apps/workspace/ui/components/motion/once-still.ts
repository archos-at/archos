const endsBySelf = ({ effect }: Animation): boolean => Number.isFinite(Number(effect?.getComputedTiming().endTime))

/** Runs once nothing inside `root` is still opening or closing, so that a scroll aims at where things come to rest. */
export function onceStill(root: Element, run: () => void): () => void {
  const moving = typeof root.getAnimations === 'function' ? root.getAnimations({ subtree: true }).filter(endsBySelf) : []
  if (moving.length === 0) {
    run()
    return () => undefined
  }
  let isWanted = true
  void Promise.allSettled(moving.map((animation) => animation.finished)).then(() => {
    if (isWanted) run()
  })
  return () => {
    isWanted = false
  }
}
