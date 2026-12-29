import type { ReadingProgress } from '@/lib/file-server/wire'

export type ReadingStage = 'none' | 'going' | 'done'

/** A scan is counted among the read ones: the program opened it and found no text. */
export const readingStage = (reading: ReadingProgress | null): ReadingStage => {
  if (!reading || reading.files === 0) return 'none'
  return reading.waiting === 0 ? 'done' : 'going'
}

export const readingPercent = ({ files, read }: ReadingProgress): number => (files === 0 ? 0 : Math.min(100, Math.floor((read / files) * 100)))
