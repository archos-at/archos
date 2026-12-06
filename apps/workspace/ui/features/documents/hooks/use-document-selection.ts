'use client'

import { useCallback, useMemo, useState } from 'react'
import type { SelectionKey } from '../lib/selection-key'

export interface DocumentSelection {
  active: boolean
  selectedKeys: ReadonlySet<SelectionKey>
  start: (key?: SelectionKey) => void
  toggle: (key: SelectionKey) => void
  set: (keys: readonly SelectionKey[]) => void
  replace: (keys: readonly SelectionKey[]) => void
  exit: () => void
}

const NONE: ReadonlySet<SelectionKey> = new Set()

export function useDocumentSelection(): DocumentSelection {
  const [active, setActive] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<SelectionKey>>(NONE)

  const start = useCallback((key?: SelectionKey) => {
    setActive(true)
    setSelectedKeys(key === undefined ? NONE : new Set([key]))
  }, [])
  const toggle = useCallback((key: SelectionKey) => {
    setSelectedKeys((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }, [])
  const set = useCallback((keys: readonly SelectionKey[]) => setSelectedKeys(new Set(keys)), [])
  const replace = useCallback((keys: readonly SelectionKey[]) => {
    setActive(keys.length > 0)
    setSelectedKeys(keys.length > 0 ? new Set(keys) : NONE)
  }, [])
  const exit = useCallback(() => {
    setActive(false)
    setSelectedKeys(NONE)
  }, [])

  return useMemo(
    () => ({ active, selectedKeys, start, toggle, set, replace, exit }),
    [active, selectedKeys, start, toggle, set, replace, exit]
  )
}
