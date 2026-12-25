import { useEffect, useState } from 'react'

export const useThrottled = <Value>(value: Value, gapMs: number, textOf: (value: Value) => string): Value => {
  const [shown, setShown] = useState(value)
  const [shownAt, setShownAt] = useState(0)
  const changed = textOf(value) !== textOf(shown)
  useEffect(() => {
    if (!changed) return
    const wait = Math.max(0, shownAt + gapMs - Date.now())
    const id = setTimeout(() => {
      setShown(() => value)
      setShownAt(Date.now())
    }, wait)
    return () => clearTimeout(id)
  }, [value, changed, shownAt, gapMs])
  return shown
}

const itself = (text: string): string => text

export const useThrottledText = (text: string, gapMs: number): string => useThrottled(text, gapMs, itself)
