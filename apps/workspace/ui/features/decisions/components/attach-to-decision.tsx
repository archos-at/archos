'use client'

import type { JSX } from 'react'
import { setDecisionAttachments } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { AttachDialog, type Attachable } from './attach-dialog'

export function AttachToDecision({
  open,
  projectId,
  collectionName,
  decision,
  readAgain,
  onAttached,
  onClose,
}: {
  open: boolean
  projectId: string
  collectionName: string | undefined
  decision: DecisionView
  readAgain: () => Promise<void>
  onAttached: (decision: DecisionView) => void
  onClose: () => void
}): JSX.Element {
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const attach = async (picked: readonly Attachable[]): Promise<void> => {
    const saved = await run(() => setDecisionAttachments(projectId, decision.id, { revision: decision.revision, documentIds: picked.map(({ id }) => id) }))
    if (!saved) return
    onAttached(saved)
    onClose()
  }
  return <AttachDialog open={open} projectId={projectId} collectionName={collectionName} holding={new Set(decision.sources.flatMap(({ documentId }) => documentId ?? []))} busy={busy} refused={refused} onPick={(picked) => void attach(picked)} onClose={onClose} />
}
