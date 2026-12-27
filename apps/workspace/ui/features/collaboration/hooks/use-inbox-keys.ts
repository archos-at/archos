'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { movesFor } from '@/lib/inbox/inbox-state'
import type { InboxItemView } from '@/lib/inbox/types'

const TYPING_OR_CHOOSING = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]'

export interface InboxKeys {
  entries: readonly InboxItemView[]
  picked: InboxItemView | null
  pick: (item: InboxItemView) => void
  finish: (item: InboxItemView) => void
  askLater: () => void
  bringBack: (item: InboxItemView) => void
  toggleRead: (item: InboxItemView) => void
}

export function useInboxKeys(keys: InboxKeys): void {
  const router = useRouter()
  const latest = useRef(keys)
  useEffect(() => {
    latest.current = keys
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const { entries, picked, pick, finish, askLater, bringBack, toggleRead } = latest.current
      const target = event.target as HTMLElement | null
      if (event.metaKey || event.ctrlKey || event.altKey || target?.closest(TYPING_OR_CHOOSING)) return
      const key = event.key.toLowerCase()
      const moves = picked ? movesFor(picked) : []
      if (key === 'j' || key === 'k') {
        const at = entries.findIndex((item) => item.id === picked?.id)
        const next = entries[at < 0 ? 0 : Math.min(entries.length - 1, Math.max(0, at + (key === 'j' ? 1 : -1)))]
        if (next) pick(next)
      } else if (!picked) return
      else if (key === 'enter' && picked.href && !target?.closest('button, a')) router.push(picked.href)
      else if (key === 'e' && moves.includes('finish')) finish(picked)
      else if (key === 'h' && moves.includes('postpone')) askLater()
      else if (key === 'z' && moves.includes('bring-back')) bringBack(picked)
      else if (key === 'r') document.querySelector<HTMLTextAreaElement>('[data-testid="inbox-opened-reply"]')?.focus()
      else if (key === 'u') toggleRead(picked)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [router])
}
