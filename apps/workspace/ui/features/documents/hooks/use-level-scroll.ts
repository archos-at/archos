'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { ringForKeys } from '@/components/ui/overlay-focus'
import { findRovingItem, ROVING_ITEM, rovingKey } from './use-roving-focus'
import { typing } from '@/components/ui/typing-target'

interface TreeFolder {
  id: string
  parentId?: string | null
}

const ROOT = ':root'
const FIRST_ITEM = ':first'
const levelOf = (folderId: string | null): string => folderId ?? ROOT

export function childTowards(folders: readonly TreeFolder[], ancestor: string | null, from: string | null): string | null {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const seen = new Set<string>()
  for (let id = from; id !== null && !seen.has(id); ) {
    seen.add(id)
    const parent = byId.get(id)?.parentId ?? null
    if (parent === ancestor) return id
    id = parent
  }
  return null
}

interface Restore {
  top: number
  focus: string | null
  sawLoading: boolean
}

export function useLevelScroll<T extends HTMLElement>({
  folderId,
  folders,
  loading,
  waitForLoad,
}: {
  folderId: string | null
  folders: readonly TreeFolder[]
  loading: boolean
  waitForLoad: boolean
}) {
  const ref = useRef<T>(null)
  const positions = useRef(new Map<string, number>())
  const level = useRef(levelOf(folderId))
  const previous = useRef(folderId)
  const pending = useRef<Restore | null>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const onScroll = () => {
      if (!pending.current) positions.current.set(level.current, element.scrollTop)
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => element.removeEventListener('scroll', onScroll)
  }, [])

  useLayoutEffect(() => {
    const from = previous.current
    if (from === folderId) return
    previous.current = folderId
    level.current = levelOf(folderId)
    const child = childTowards(folders, folderId, from)
    if (child === null) {
      if (!loading) {
        if (ref.current) ref.current.scrollTop = 0
        positions.current.set(level.current, 0)
      }
      const active = document.activeElement
      const inPane = active === document.body || (active instanceof Node && ref.current?.contains(active) === true)
      pending.current = inPane || loading ? { top: 0, focus: inPane ? FIRST_ITEM : null, sawLoading: false } : null
      return
    }
    pending.current = { top: positions.current.get(level.current) ?? 0, focus: child, sawLoading: false }
  }, [folderId, folders, loading])

  useLayoutEffect(() => {
    const restore = pending.current
    const element = ref.current
    if (!restore || !element) return
    if (loading) {
      restore.sawLoading = true
      return
    }
    if (waitForLoad && !restore.sawLoading) return
    pending.current = null
    element.scrollTop = restore.top
    positions.current.set(level.current, restore.top)
    const target =
      restore.focus === FIRST_ITEM
        ? element.querySelector<HTMLElement>(`[${ROVING_ITEM}]`)
        : restore.focus
          ? findRovingItem(rovingKey('folder', restore.focus), element)
          : null
    if (target && !typing(document.activeElement)) target.focus({ preventScroll: true, ...ringForKeys() })
  })

  return ref
}
