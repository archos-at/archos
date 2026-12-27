import { counted, toCheck, type ShownHit, type SymbolCount } from './sheet-pointing'

export interface CountRun {
  run: number
  revision: number
  saved: boolean
  savedAs: string | null
}

export interface TappedCount {
  asked: boolean
  fallbackRoom: number | null
  revision: number
}

export const decidedRun = <T extends CountRun>(now: T): T => ({ ...now, revision: now.revision + 1, saved: false })

export function keptRun<T extends CountRun>(now: T, started: Pick<CountRun, 'run' | 'revision'>, savedAs: string): T {
  if (now.run !== started.run) return now
  return { ...now, savedAs, saved: now.revision === started.revision }
}

export function fallsBackToRoom(count: TappedCount, settled: boolean, view: SymbolCount | null, hits: readonly ShownHit[]): boolean {
  if (!settled || count.asked || count.fallbackRoom === null || count.revision !== 0) return false
  if (view === null || view.read === false) return false
  return counted(hits).length <= 1 && toCheck(hits).length === 0
}
