export const RUN_SLICE_ITEMS = 10
const RUN_SLICE_BUDGET_MS = 120_000

interface SliceSize {
  most: number
  budgetMs: number
}

const USUAL: SliceSize = { most: RUN_SLICE_ITEMS, budgetMs: RUN_SLICE_BUDGET_MS }

export function sliceOf<T>(items: readonly T[], from: number, { most, budgetMs } = USUAL): { take: () => T | undefined; next: () => number } {
  const started = Date.now()
  let at = from
  return {
    take: () => {
      if (at >= items.length || at - from >= most || Date.now() - started > budgetMs) return undefined
      at += 1
      return items[at - 1]
    },
    next: () => at,
  }
}
