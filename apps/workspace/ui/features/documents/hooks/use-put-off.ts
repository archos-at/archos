import { useCallback, useEffect, useState } from 'react'

const KEY = 'files.revisions.put-off'
const KEPT = 50

function putOffBefore(): string[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((one): one is string => typeof one === 'string') : []
  } catch {
    return []
  }
}

/** Put off by this person on this device, until what is asked changes: `asked` names it. */
export function usePutOff(asked: string): { putOff: boolean | null; later: () => void } {
  const [known, setKnown] = useState<readonly string[] | null>(null)
  useEffect(() => setKnown(putOffBefore()), [])
  const later = useCallback(() => {
    const kept = [asked, ...putOffBefore().filter((one) => one !== asked)].slice(0, KEPT)
    setKnown(kept)
    try {
      window.localStorage.setItem(KEY, JSON.stringify(kept))
    } catch {
      return
    }
  }, [asked])
  return { putOff: known === null ? null : known.includes(asked), later }
}
