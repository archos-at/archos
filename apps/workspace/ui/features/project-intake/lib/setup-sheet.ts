import { setupStepProgress, type SetupActivity, type SetupProgress } from '@/components/shell/setup-progress'
import type { IntakeView } from '@/lib/project-intake/types'
import type { SetupStepId } from '../components/steps/types'
import { questionRound } from './question-round'

export type SetupWork = Extract<SetupActivity, 'uploading' | 'analyzing'>

export function documentsAwaitReading(view: IntakeView): boolean {
  return view.status === 'waiting' && view.counts.documentsRead + view.counts.unreadDocuments > 0
}

export function setupWorkOf(view: IntakeView, { uploading, awaiting }: { uploading: boolean; awaiting: boolean }): SetupWork | null {
  if (view.status === 'completed') return null
  if (uploading) return 'uploading'
  return view.status === 'reading' || (awaiting && documentsAwaitReading(view)) ? 'analyzing' : null
}

/** The step after a finished reading: the questions it left open, else the profile it filled in. */
export function stepAfterReading(view: IntakeView): SetupStepId {
  return questionRound(view).openIds.length > 0 ? 'questions' : 'profile'
}

export function setupProgressOf(
  view: IntakeView,
  kept: SetupStepId,
  work: SetupWork | null,
  uploads?: { arrived: number; total: number }
): SetupProgress | null {
  if (view.status === 'completed') return null
  const { counts } = view
  const documents =
    work === 'uploading' && uploads
      ? { read: uploads.arrived, total: uploads.total }
      : view.status === 'reading' || view.status === 'failed'
      ? { read: view.readingProgress.documentsOpened, total: view.readingProgress.documentsTotal }
      : { read: counts.documentsRead, total: counts.documentsRead + counts.unreadDocuments }
  const ended = work === null && kept === 'reading' && (view.status === 'ready' || view.status === 'failed') ? view.status : null
  return {
    ...setupStepProgress(ended === 'ready' ? stepAfterReading(view) : kept),
    openQuestions: questionRound(view).openIds.length,
    documents: documents.total > 0 ? documents : null,
    activity: work ?? ended,
  }
}
