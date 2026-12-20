import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { parseJsonBody, parseQuery, type ApiContext } from '@/lib/api/handler'
import { DEFAULT_PAGE_LIMIT, offsetPageOf, pageOfList } from '@/lib/api/offset-page'
import { BadRequestError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { createFolderSchema, ensureFoldersSchema, shelfFolderListQuerySchema, updateFolderSchema } from './folder-wire'
import { FOLDER_NAME_TAKEN_REASON } from '@/lib/projects/folder-bin-codes'
import { maskChatText } from '@/lib/upload-screening/service'
import { FOLDER_NAME_TAKEN, type DeleteFolderResult, type FolderRow } from './shelf-folders'

type Outcome<T> = ({ ok: true } & T) | { ok: false; error: string }

function unwrap<T extends object>(outcome: Outcome<T>): T {
  if (outcome.ok) return outcome
  const details = outcome.error === FOLDER_NAME_TAKEN ? { reason: FOLDER_NAME_TAKEN_REASON } : undefined
  throw new BadRequestError(outcome.error, details)
}

export async function foldersForReader<T extends { description: string | null }>(
  organizationId: string,
  folders: T[],
): Promise<T[]> {
  if (!actingReaderIsAgent()) return folders
  return Promise.all(
    folders.map(async (folder) =>
      folder.description ? { ...folder, description: (await maskChatText(organizationId, folder.description)).text } : folder,
    ),
  )
}

export function pageOfFolders<T>(folders: T[], query: { limit?: number; cursor?: string }): { folders: T[]; nextCursor?: string | null } {
  if (query.limit === undefined && !query.cursor) return { folders }
  const { rows, nextCursor } = pageOfList(folders, offsetPageOf({ limit: query.limit ?? DEFAULT_PAGE_LIMIT, cursor: query.cursor }))
  return { folders: rows, nextCursor }
}

export function listFoldersHandler<P>(list: (params: P, session: AuthorizedSession) => Promise<FolderRow[]>) {
  return async ({ session, params, request }: ApiContext<P>): Promise<unknown> => {
    const query = parseQuery(request, shelfFolderListQuerySchema)
    return pageOfFolders(await foldersForReader(session.organizationId, await list(params, session)), query)
  }
}

export function createFolderHandler<P>(
  create: (
    params: P,
    session: AuthorizedSession,
    input: { name: string; parentId: string | null },
  ) => Promise<Outcome<{ folder: FolderRow }>>,
) {
  return async ({ session, params, request }: ApiContext<P>): Promise<unknown> => {
    const { name, parentId } = await parseJsonBody(request, createFolderSchema)
    const { folder } = unwrap(await create(params, session, { name, parentId: parentId ?? null }))
    return { folder }
  }
}

export function updateFolderHandler<P extends { folderId: string }>(
  update: (
    params: P,
    session: AuthorizedSession,
    patch: { name?: string; parentId?: string | null; description?: string | null },
    request: Request,
  ) => Promise<Outcome<{ folder: FolderRow }>>,
) {
  return async ({ session, params, request }: ApiContext<P>): Promise<unknown> => {
    const body = await parseJsonBody(request, updateFolderSchema)
    const { folder } = unwrap(
      await update(params, session, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
      }, request),
    )
    return { folder }
  }
}

export function deleteFolderHandler<P extends { folderId: string }, R extends object = DeleteFolderResult>(
  remove: (params: P, session: AuthorizedSession, request: Request) => Promise<Outcome<{ result: R }>>,
) {
  return async ({ session, params, request }: ApiContext<P>): Promise<unknown> =>
    unwrap(await remove(params, session, request)).result
}

export function ensureFoldersHandler<P>(
  ensure: (
    params: P,
    session: AuthorizedSession,
    input: { parentId: string | null; paths: string[] },
  ) => Promise<Outcome<{ folders: FolderRow[]; folderIdByPath: Record<string, string> }>>,
) {
  return async ({ session, params, request }: ApiContext<P>): Promise<unknown> => {
    const { parentId, paths } = await parseJsonBody(request, ensureFoldersSchema)
    const { folders, folderIdByPath } = unwrap(
      await ensure(params, session, { parentId: parentId ?? null, paths }),
    )
    return { folders, folderIdByPath }
  }
}
