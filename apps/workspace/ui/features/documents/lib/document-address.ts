import type { LocatedDocumentRow } from '@/lib/documents/level-client'
import { isPersonalShelfCollectionName } from '@/lib/personal-shelf/collection'
import type { CopyTarget } from '@/lib/projects/document-copy-runs/types'
import { hrefOnShelf } from './copy-shelf'

export function shelfOfRow({ projectId, collectionName }: Pick<LocatedDocumentRow, 'projectId' | 'collectionName'>): CopyTarget {
  if (projectId) return { scope: 'project', projectId }
  return { scope: collectionName && isPersonalShelfCollectionName(collectionName) ? 'personal' : 'office_shelf' }
}

export const addressOfRow = (row: LocatedDocumentRow): string => hrefOnShelf(shelfOfRow(row), row.id)
