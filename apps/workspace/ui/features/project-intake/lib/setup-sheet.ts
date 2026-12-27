import { setupStepProgress, type SetupProgress } from '@/components/shell/setup-progress'
import type { IntakeView } from '@/lib/project-intake/types'
import type { SetupStepId } from '../components/steps/types'
import { questionRound } from './question-round'

export function setupProgressOf(view: IntakeView, step: SetupStepId): SetupProgress | null {
  if (view.status === 'completed') return null
  const { counts } = view
  const documents =
    view.status === 'reading'
      ? { read: view.readingProgress.documentsOpened, total: view.readingProgress.documentsTotal }
      : { read: counts.documentsRead, total: counts.documentsRead + counts.unreadDocuments }
  return {
    ...setupStepProgress(step),
    openQuestions: questionRound(view).openIds.length,
    documents: documents.total > 0 ? documents : null,
  }
}
