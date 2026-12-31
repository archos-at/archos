import type { ReadingProgress } from '@/lib/file-server/wire'

export type ReadingStage = 'none' | 'going' | 'done'

/** A scan is counted among the read ones: the program opened it and found no text. */
export const readingStage = (reading: ReadingProgress | null): ReadingStage => {
  if (!reading || reading.files === 0) return 'none'
  return reading.waiting === 0 ? 'done' : 'going'
}

export const readingPercent = ({ files, read }: ReadingProgress): number => (files === 0 ? 0 : Math.min(100, Math.floor((read / files) * 100)))

export interface ReadingSeen {
  waiting: number
  at: number
}

const LONG_ENOUGH_MS = 60_000
const HOUR_MIN = 60

/** From the pace of what was read while somebody looked on, in steps a person would say. Null as long as that is a guess. */
export function minutesLeft(first: ReadingSeen, now: ReadingSeen): number | null {
  const passed = now.at - first.at
  const done = first.waiting - now.waiting
  if (passed < LONG_ENOUGH_MS || done <= 0) return null
  const minutes = ((now.waiting / done) * passed) / 60_000
  const step = minutes < HOUR_MIN ? 5 : HOUR_MIN
  return Math.max(step, Math.ceil(minutes / step) * step)
}
