import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isOrgAdmin } from '@/lib/authz/organizations'
import { missingFolderOf } from './folder-request'
import { linkedFolderOf, mountedFor } from './reach'
import type { LinkedFolder, ServerInProject } from './wire'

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

/** What a chat in this project reaches of the office’s server, and what this person can do where it reaches nothing. */
export async function serverInProject(session: AuthorizedSession, projectId: string): Promise<ServerInProject> {
  const folders = await linkedFolders(session, projectId)
  return { folders, missing: folders.length > 0 ? null : await missingFolderOf(session, projectId), mayLink: isOrgAdmin(session) }
}
