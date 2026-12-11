import { handModelView, type BimModelHeaderView, type BimModelView } from '@/features/bim/model-handoff'
import { modelFile } from './lib/model-file'
import { openFilePeek } from './lib/open-file-peek'

export function openModel(model: BimModelHeaderView, view: BimModelView, projectId: string): void {
  handModelView(model.documentId, view)
  openFilePeek({ file: modelFile(model), source: 'project', projectId })
}
