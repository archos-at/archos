import { useCallback, useEffect, useState } from 'react'
import { readStoredIds, writeStored } from '../lib/stored-values'

const KEY = 'files.revisions.put-off'
const KEPT = 50

/** Put off by this person on this device, until what is asked changes: `asked` names it. */
export function usePutOff(asked: string): { putOff: boolean | null; later: () => void } {
  const [known, setKnown] = useState<readonly string[] | null>(null)
  useEffect(() => setKnown(readStoredIds(KEY)), [])
  const later = useCallback(() => {
    const kept = [asked, ...readStoredIds(KEY).filter((one) => one !== asked)].slice(0, KEPT)
    setKnown(kept)
    writeStored(KEY, JSON.stringify(kept))
  }, [asked])
  return { putOff: known === null ? null : known.includes(asked), later }
}
