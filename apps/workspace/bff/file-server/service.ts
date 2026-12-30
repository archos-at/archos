import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { linkedFolderOf, mountedFor } from './reach'
import type { LinkedFolder } from './wire'

export type { KeptFile, KeptFiles, LinkedFolder } from './wire'
export { browseServer, type ServerQuestion, type ServerTool } from './browse'
export { manyInOneGo } from './keep-check'
export { filingPlaceFor, keepServerFiles } from './keep-service'
export { projectsOnServer, searchOfficeServer } from './office-search'
export { newerOnServer } from './newer-copies'
export { saveToServer } from './save-service'
export { readServerFile, stageServerFile, type ServerFile } from './transfer'

export async function linkedFolders(session: AuthorizedSession, projectId: string): Promise<LinkedFolder[]> {
  return (await mountedFor(session, projectId)).map((mounted) => linkedFolderOf(mounted))
}
