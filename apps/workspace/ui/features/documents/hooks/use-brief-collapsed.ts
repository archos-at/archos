'use client'

import { useCallback, useEffect, useState } from 'react'
import { readStored, writeStored } from '../lib/stored-values'

const BRIEF_STORAGE_KEY = 'files.brief.collapsed'

export function useBriefCollapsed(phone = false): readonly [boolean, (next: boolean) => void] {
  const [collapsed, setCollapsed] = useState(true)
  useEffect(() => {
    if (phone) {
      setCollapsed(true)
      return
    }
    if (readStored(BRIEF_STORAGE_KEY) === '0') setCollapsed(false)
  }, [phone])
  const select = useCallback(
    (next: boolean) => {
      setCollapsed(next)
      if (!phone) writeStored(BRIEF_STORAGE_KEY, next ? '1' : '0')
    },
    [phone]
  )
  return [collapsed, select] as const
}
