export const RUN_SLICE_ITEMS = 10
const RUN_SLICE_BUDGET_MS = 120_000

export function sliceOf<T>(items: readonly T[], from: number): { take: () => T | undefined; next: () => number } {
  const started = Date.now()
  let at = from
  return {
    take: () => {
      if (at >= items.length || at - from >= RUN_SLICE_ITEMS || Date.now() - started > RUN_SLICE_BUDGET_MS) return undefined
      at += 1
      return items[at - 1]
    },
    next: () => at,
  }
}
