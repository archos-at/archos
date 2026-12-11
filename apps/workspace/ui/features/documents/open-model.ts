import { handModelView, type BimModelHeaderView, type BimModelView } from '@/features/bim/model-handoff'
import { modelFile } from './lib/model-file'
import { openFilePeek } from './lib/open-file-peek'

export function openModel(model: BimModelHeaderView, view: BimModelView, projectId: string | null): void {
  handModelView(model.documentId, view)
  openFilePeek({ file: modelFile(model), source: projectId ? 'project' : 'office', projectId })
}
