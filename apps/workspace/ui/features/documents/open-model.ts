import { handModelView, type BimModelHeaderView, type BimModelView } from '@/features/bim/model-handoff'
import { modelFile } from './lib/model-file'
import { openFilePeek } from './lib/open-file-peek'

/** Opens the model an answer talks about. */
export function openModelOfAnswer(model: BimModelHeaderView, view: BimModelView, projectId: string | null): void {
  handModelView(model.documentId, view, 'answer')
  peekAt(model, projectId)
}

export function openModel(model: BimModelHeaderView, view: BimModelView, projectId: string | null): void {
  handModelView(model.documentId, view)
  peekAt(model, projectId)
}

function peekAt(model: BimModelHeaderView, projectId: string | null): void {
  openFilePeek({ file: modelFile(model), source: projectId ? 'project' : 'office', projectId })
}
