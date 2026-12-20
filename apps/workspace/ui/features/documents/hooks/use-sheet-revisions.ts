'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { readSheetRevisions } from '@/lib/documents/sheet-revisions-client'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'

interface Listed {
  documentId: string
  revisions: SheetRevision[] | null
  failed: boolean
}

/** One sheet's revisions, newest first, read once the view opens and again on `reload`. */
export function useSheetRevisions(documentId: string, { enabled = true }: { enabled?: boolean } = {}) {
  const [listed, setListed] = useState<Listed | null>(null)
  const ticket = useRef(0)

  const reload = useCallback(async () => {
    const mine = ++ticket.current
    try {
      const { revisions } = await readSheetRevisions(documentId)
      if (mine === ticket.current) setListed({ documentId, revisions, failed: false })
    } catch {
      if (mine === ticket.current) setListed((was) => ({ documentId, revisions: was?.documentId === documentId ? was.revisions : null, failed: true }))
    }
  }, [documentId])

  useEffect(() => {
    if (!enabled) return
    void reload()
  }, [enabled, reload])

  const current = listed?.documentId === documentId ? listed : null
  return { revisions: current?.revisions ?? null, failed: current?.failed ?? false, loading: enabled && current === null, reload }
}
