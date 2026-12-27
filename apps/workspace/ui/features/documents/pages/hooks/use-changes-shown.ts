'use client'

import { useEffect, useState } from 'react'
import { pageClient } from '../lib/page-client'
import type { PageWriting } from './use-page-writing'

export interface ChangesShown {
  readonly isShown: boolean
  readonly show: () => Promise<void>
  readonly hide: () => void
}

/** Marks what the agent changed on the page, against the text before it, for as long as the reader wants to see it. */
export function useChangesShown({ view, markChangesSince, revealChange }: Pick<PageWriting, 'view' | 'markChangesSince' | 'revealChange'>): ChangesShown {
  const [compared, setCompared] = useState<{ versionId: string; text: string } | null>(null)
  const { id, contentHash, agentEdit } = view
  const versionId = agentEdit?.beforeVersionId ?? null
  const before = compared !== null && compared.versionId === versionId ? compared.text : null

  useEffect(() => {
    if (before === null) return
    markChangesSince(before)
    return () => markChangesSince(null)
  }, [before, contentHash, markChangesSince])
  useEffect(() => {
    if (before !== null) revealChange()
  }, [before, revealChange])

  return {
    isShown: before !== null,
    show: async () => {
      if (versionId !== null) setCompared({ versionId, text: await pageClient.wordsOfVersion(id, versionId) })
    },
    hide: () => setCompared(null),
  }
}
