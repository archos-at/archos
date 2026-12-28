import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { browse } from './browse'
import { keep } from './keep-service'
import { linkedFolderOf, mountedFor } from './reach'
import { readThrough, stage } from './transfer'
import type { KeptFiles, KeepRequest, LinkedFolder } from './wire'

export type { KeptFile, KeptFiles, LinkedFolder } from './wire'
export { saveToServer } from './save-service'

export type ServerTool = 'list' | 'glob' | 'grep' | 'read'
export type ServerQuestion = { how: ServerTool; path?: string; paths?: string[]; [argument: string]: unknown }

export interface ServerFile {
  name: string
  mimeType: string
  size: number
  modified: string
  stream: ReadableStream<Uint8Array>
}

/** One question about a project’s folders on the office’s server. Answers records with `/server/…` paths. */
export const browseServer = (session: AuthorizedSession, projectId: string, question: ServerQuestion, signal?: AbortSignal): Promise<Record<string, unknown>> =>
  browse(session, projectId, question, signal)

export async function linkedFolders(session: AuthorizedSession, projectId: string): Promise<LinkedFolder[]> {
  return (await mountedFor(session, projectId)).map((mounted) => linkedFolderOf(mounted))
}

export const readServerFile = (session: AuthorizedSession, projectId: string, path: string, signal?: AbortSignal): Promise<ServerFile> => readThrough(session, projectId, path, signal)

/** Stages the bytes so that anything that takes a `stagedFileId` can use them. */
export const stageServerFile = (session: AuthorizedSession, projectId: string, path: string, signal?: AbortSignal): Promise<{ stagedFileId: string; name: string }> =>
  stage(session, projectId, path, signal)

export const keepServerFiles = (session: AuthorizedSession, projectId: string, input: KeepRequest, request: Request): Promise<KeptFiles> => keep(session, projectId, input, request)
