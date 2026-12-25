import { useCallback } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import type { RevisionLinks } from '@/lib/documents/revision-links'
import type { RevisionQuestionOutcome, RevisionQuestionSaid } from '../lib/revision-question-client'
import { requestRevisionLink } from '../lib/revision-request'

type OfferUndo = (said: RevisionQuestionSaid, outcome: Pick<RevisionQuestionOutcome, 'answered'>, onUndone?: (revisions: RevisionQuestionOutcome['revisions']) => void) => void

/** Says what an answer did, with the way back: each pair is an open question again, whether it was linked or refused. */
export function useRevisionUndo(): OfferUndo {
  const t = useTranslations(documentChangesCopy)
  return useCallback(
    (said, { answered }, onUndone) => {
      const undo = async (): Promise<void> => {
        let failed = false
        const revisions = new Map<string, RevisionLinks>()
        for (const pair of answered.toReversed()) {
          try {
            const { newer, older } = await requestRevisionLink(pair.newerId, pair.olderId, false, true)
            revisions.set(pair.newerId, newer).set(pair.olderId, older)
          } catch {
            failed = true
          }
        }
        if (failed) toast.error(t('link.undoFailed'))
        else toast.success(t('link.undone'))
        onUndone?.([...revisions].map(([id, revision]) => ({ id, revision })))
      }
      toast.success(said === 'no' ? t('link.refused') : t('link.confirmed', { count: answered.length }), {
        action: { label: t('link.undo'), onClick: () => void undo() },
      })
    },
    [t]
  )
}
