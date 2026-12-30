/** Runs `task` once the browser has nothing more urgent to do. Safari has no idle callback, so there it waits a moment. */
export function whenIdle(task: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(() => task(), { timeout: 5000 })
    return () => cancelIdleCallback(id)
  }
  const id = setTimeout(task, 1000)
  return () => clearTimeout(id)
}
