import { useEffect, useState } from 'react'

type Words = string | number

const SETTLES_AFTER_MS = 500

/** Whether these words took the place of others. Words that keep changing, like a zoom level, do not move. */
export const useChangedWords = (words: Words) => {
  const [shown, setShown] = useState({ words, replaced: false, moves: false, falls: false, settled: true })
  if (shown.words !== words) {
    setShown({
      words,
      replaced: true,
      moves: shown.settled,
      falls: typeof words === 'number' && typeof shown.words === 'number' && words < shown.words,
      settled: false,
    })
  }
  const { settled } = shown
  useEffect(() => {
    if (settled) return
    const timer = setTimeout(() => setShown((now) => ({ ...now, settled: true })), SETTLES_AFTER_MS)
    return () => clearTimeout(timer)
  }, [settled, words])
  return shown
}
