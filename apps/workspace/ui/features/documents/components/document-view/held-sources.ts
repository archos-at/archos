'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { PageSource, SourceLoader } from '../revision-compare/types'

/** One open source per document while the change list is open, however many cards draw from it; closing the list lets them go. */
export function useHeldSources(load: SourceLoader, open: boolean): SourceLoader {
  const held = useRef(new Map<string, Promise<PageSource>>())
  useEffect(() => {
    if (!open) return
    const sources = held.current
    return () => {
      for (const source of sources.values()) void source.then((one) => one.destroy(), () => {})
      sources.clear()
    }
  }, [load, open])
  return useCallback<SourceLoader>(
    (file) => {
      const key = `${file.id}:${file.versionId ?? ''}`
      let source = held.current.get(key)
      if (!source) {
        source = load(file)
        held.current.set(key, source)
        source.catch(() => held.current.delete(key))
      }
      return source.then((one) => ({ ...one, destroy: () => {} }))
    },
    [load]
  )
}
