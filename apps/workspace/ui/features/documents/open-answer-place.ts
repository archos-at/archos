import { answersShownOn, pointAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { readsOn, type AnswerLetter, type PlanRevision } from '@/shared/cards/answer-places'
import { openDocumentPeek, type DocumentStatusRow } from './lib/open-filed-document'
import { isDocumentShown, presentationForAnswerPlace } from './lib/open-subject-file'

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

/** Why a pressed letter's place is not shown, for the chat to say. */
export type PlaceNotShown = 'notOpened' | 'revisionUnknown'

const VIEW_REPORT_WAIT_MS = 2000

type Reported = PlanRevision | null | undefined

let latestPress = 0

const drawnOnCurrent = ({ revisionId }: AnswerLetter, { currentRevisionId }: DocumentStatusRow): boolean =>
  !revisionId || !currentRevisionId || currentRevisionId === revisionId

function viewReport(documentId: string, stillWanted: () => boolean): Promise<Reported> {
  let stop = () => {}
  return new Promise<Reported>((resolve) => {
    const timer = setTimeout(() => resolve(undefined), VIEW_REPORT_WAIT_MS)
    const unsubscribe = useAnswerOnPlan.subscribe(() => {
      const reported = answersShownOn(documentId)
      if (reported !== undefined || !stillWanted()) resolve(reported)
    })
    stop = () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }).finally(() => stop())
}

export async function openAnswerPlace(
  { messageId, answeredAt, place, projectId }: AnswerPlaceTarget,
  { onOtherRevision, open = openDocumentPeek }: AnswerPlaceOpeners
): Promise<PlaceNotShown | null> {
  latestPress += 1
  const press = latestPress
  const { documentId, letter, revisionId } = place
  const { picked, pointed } = useAnswerOnPlan.getState()
  const key = pointAnswerPlace(messageId, letter, 'text', documentId)
  const stillWanted = () => press === latestPress && useAnswerOnPlan.getState().pointed?.key === key
  const giveBack = () => useAnswerOnPlan.setState({ picked, pointed })
  const elsewhere = (): PlaceNotShown | null => {
    giveBack()
    if (!revisionId) return 'revisionUnknown'
    onOtherRevision(place)
    return null
  }
  const shown = answersShownOn(documentId)
  if (shown !== undefined && !readsOn(revisionId, answeredAt, shown)) return elsewhere()
  if (isDocumentShown(documentId)) {
    if (shown !== undefined) return null
    const reported = await viewReport(documentId, stillWanted)
    if (!stillWanted()) return null
    if (!isDocumentShown(documentId)) {
      giveBack()
      return null
    }
    if (reported === undefined) return revisionId ? elsewhere() : null
    return readsOn(revisionId, answeredAt, reported) ? null : elsewhere()
  }
  const beforeOpen =
    shown === undefined
      ? (row: DocumentStatusRow) => {
          if (drawnOnCurrent(place, row)) return true
          elsewhere()
          return false
        }
      : undefined
  const opened = await open({ documentId, projectId, source: projectId ? 'project' : 'session', stillWanted, beforeOpen, presentation: presentationForAnswerPlace() })
  if (opened || !stillWanted()) return null
  giveBack()
  return 'notOpened'
}
