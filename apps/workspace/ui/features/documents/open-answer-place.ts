import { answersShownOn, pointAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { readsOn, type AnswerLetter } from '@/shared/cards/answer-places'
import { openDocumentPeek, type DocumentStatusRow } from './lib/open-filed-document'
import { isDocumentShown } from './lib/open-subject-file'

export interface AnswerPlaceTarget {
  messageId: string
  answeredAt: Date
  place: AnswerLetter
  projectId?: string | null
}

export interface AnswerPlaceOpeners {
  /** Shows the place on a Fassung the view does not draw it on. */
  onOtherRevision: (place: AnswerLetter) => void
  open?: typeof openDocumentPeek
}

const drawnOnCurrent = ({ revisionId }: AnswerLetter, { currentRevisionId }: DocumentStatusRow): boolean =>
  !revisionId || !currentRevisionId || currentRevisionId === revisionId

export async function openAnswerPlace(
  { messageId, answeredAt, place, projectId }: AnswerPlaceTarget,
  { onOtherRevision, open = openDocumentPeek }: AnswerPlaceOpeners
): Promise<boolean> {
  const { documentId, letter } = place
  const { picked, pointed } = useAnswerOnPlan.getState()
  const key = pointAnswerPlace(messageId, letter, 'text', documentId)
  const stillWanted = () => useAnswerOnPlan.getState().pointed?.key === key
  const giveBack = () => useAnswerOnPlan.setState({ picked, pointed })
  const onOther = () => {
    giveBack()
    onOtherRevision(place)
  }
  const shown = answersShownOn(documentId)
  if (shown !== undefined && !readsOn(place.revisionId, answeredAt, shown)) {
    onOther()
    return true
  }
  if (isDocumentShown(documentId)) return true
  const beforeOpen =
    shown === undefined
      ? (row: DocumentStatusRow) => {
          if (drawnOnCurrent(place, row)) return true
          onOther()
          return false
        }
      : undefined
  const opened = await open({ documentId, projectId, source: projectId ? 'project' : 'session', stillWanted, beforeOpen })
  if (opened || !stillWanted()) return true
  giveBack()
  return false
}
