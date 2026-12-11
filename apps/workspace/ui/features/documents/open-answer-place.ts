import { answersShownOn, pointAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { readSheetRevisions } from '@/bff/documents/sheet-revisions-client'
import type { AnswerLetter } from '@/shared/cards/answer-places'
import { openDocumentPeek } from './lib/open-filed-document'
import { isDocumentShown } from './lib/open-subject-file'

export interface AnswerPlaceTarget {
  messageId: string
  place: AnswerLetter
  projectId?: string | null
}

export interface AnswerPlaceOpeners {
  /** Shows the place on its own Fassung, the one the view does not show; false when it cannot. */
  onFassung: (place: AnswerLetter) => boolean
  open?: typeof openDocumentPeek
  currentFassung?: (documentId: string) => Promise<string | null>
}

async function readCurrentFassung(documentId: string): Promise<string | null> {
  try {
    const { revisions } = await readSheetRevisions(documentId)
    return revisions.find((revision) => revision.current)?.versionId ?? null
  } catch {
    return null
  }
}

function drawnInView({ documentId, revisionId }: AnswerLetter): boolean | null {
  if (!revisionId) return true
  const shown = answersShownOn(documentId)
  if (shown === undefined) return null
  return shown === null || shown.versionId === revisionId
}

async function drawnOnCurrent(
  { documentId, revisionId }: AnswerLetter,
  currentFassung: (documentId: string) => Promise<string | null>
): Promise<boolean> {
  const current = await currentFassung(documentId)
  return current === null || current === revisionId
}

export async function openAnswerPlace(
  { messageId, place, projectId }: AnswerPlaceTarget,
  { onFassung, open = openDocumentPeek, currentFassung = readCurrentFassung }: AnswerPlaceOpeners
): Promise<boolean> {
  const { documentId, letter } = place
  const { picked, pointed } = useAnswerOnPlan.getState()
  const key = pointAnswerPlace(messageId, letter, 'text', documentId)
  const stillWanted = () => useAnswerOnPlan.getState().pointed?.key === key
  const giveBack = () => useAnswerOnPlan.setState({ picked, pointed })
  const drawn = drawnInView(place) ?? (await drawnOnCurrent(place, currentFassung))
  if (!stillWanted()) return true
  if (!drawn) {
    giveBack()
    return onFassung(place)
  }
  if (isDocumentShown(documentId)) return true
  const opened = await open({ documentId, projectId, source: projectId ? 'project' : 'session', stillWanted })
  if (opened || !stillWanted()) return true
  giveBack()
  return false
}
