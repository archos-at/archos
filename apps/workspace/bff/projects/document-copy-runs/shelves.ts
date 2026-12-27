import { OFFICE_SHELF, personalShelf, projectShelf, shelfKey, type DocumentShelf } from '@/lib/documents/shelf'
import type { CopyTarget, DocumentCopyRunScope } from './types'

interface RunShelves {
  scope: DocumentCopyRunScope
  projectId: string | null
  targetScope: DocumentCopyRunScope | null
  targetProjectId: string | null
  requestedBy: string
}

function shelfOf(scope: DocumentCopyRunScope, projectId: string | null, userId: string): DocumentShelf {
  if (scope === 'project' && projectId) return projectShelf(projectId)
  if (scope === 'office_shelf') return OFFICE_SHELF
  return personalShelf(userId)
}

export function sourceShelfOf(run: RunShelves): DocumentShelf {
  return shelfOf(run.scope, run.projectId, run.requestedBy)
}

export function targetShelfOf(run: RunShelves): DocumentShelf {
  if (!run.targetScope) return sourceShelfOf(run)
  return shelfOf(run.targetScope, run.targetProjectId, run.requestedBy)
}

export function copiesAcross(run: RunShelves): boolean {
  return shelfKey(sourceShelfOf(run)) !== shelfKey(targetShelfOf(run))
}

export function shelfOfTarget(target: CopyTarget, userId: string): DocumentShelf {
  return shelfOf(target.scope, target.scope === 'project' ? target.projectId : null, userId)
}

export function copyTargetOf(shelf: DocumentShelf): CopyTarget {
  if (shelf.kind === 'project') return { scope: 'project', projectId: shelf.projectId }
  return { scope: shelf.kind }
}
