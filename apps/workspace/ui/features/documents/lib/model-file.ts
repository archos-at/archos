import type { BimModelHeaderView } from '@/features/bim/model-handoff'
import type { FileItem } from '../file-types'

export function modelFile(model: BimModelHeaderView): FileItem {
  return {
    id: model.documentId,
    filename: model.filename,
    displayName: model.displayName,
    fileSize: null,
    contentType: null,
    status: 'completed',
    folderId: null,
    createdAt: model.updatedAt,
    errorMessage: null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    topics: null,
    capture: null,
  }
}
