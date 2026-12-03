export interface CountRun {
  run: number
  revision: number
  saved: boolean
  savedAs: string | null
}

export const decidedRun = <T extends CountRun>(now: T): T => ({ ...now, revision: now.revision + 1, saved: false })

export function keptRun<T extends CountRun>(now: T, started: Pick<CountRun, 'run' | 'revision'>, savedAs: string): T {
  if (now.run !== started.run) return now
  return { ...now, savedAs, saved: now.revision === started.revision }
}
