const isEnding = ({ effect, playState }: Animation): boolean =>
  playState === 'running' && Number.isFinite(Number(effect?.getComputedTiming().endTime))

/** Runs once nothing inside `root` is still opening or closing, so that a scroll aims at where things come to rest. It
    first looks a frame later: what a press opens is mounted only after the effects of that press. */
export function onceStill(root: Element, run: () => void): () => void {
  let isWanted = true
  const runOrWait = (): void => {
    if (!isWanted) return
    const moving = typeof root.getAnimations === 'function' ? root.getAnimations({ subtree: true }).filter(isEnding) : []
    if (moving.length === 0) run()
    else void Promise.allSettled(moving.map((animation) => animation.finished)).then(runOrWait)
  }
  const start = requestAnimationFrame(runOrWait)
  return () => {
    isWanted = false
    cancelAnimationFrame(start)
  }
}
