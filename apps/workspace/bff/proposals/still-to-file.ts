import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { listOfficeShelfFolders } from '@/lib/office-shelf/folder-service'
import { listProjectFolders } from '@/lib/projects/folder-service'
import { folderPathKey } from '@/lib/projects/folders'
import type { ItemDocument } from './executors'
import type { KindPayload } from './kinds'

type PathOf = (folderId: string) => string | undefined

export function filingSuggestionTarget(typed: KindPayload, originConversationId: string | null): string | null {
  if (typed.kind !== 'file_operation' || originConversationId !== null) return null
  const { operation, basis, operations } = typed.payload
  return operation === 'move' && basis ? (operations[0]?.target_folder ?? null) : null
}

export function stillToFile(documents: readonly ItemDocument[], target: string, pathOf: PathOf): ItemDocument[] {
  const wanted = folderPathKey(target)
  return documents.filter(({ folderId }) => folderId === null || folderPathKey(pathOf(folderId)) !== wanted)
}

export async function shelfFolderPaths(session: AuthorizedSession, projectId: string | null): Promise<PathOf> {
  const folders = projectId ? await listProjectFolders(projectId, session) : await listOfficeShelfFolders(session)
  const paths = new Map(folders.map((folder) => [folder.id, folder.path]))
  return (folderId) => paths.get(folderId)
}
