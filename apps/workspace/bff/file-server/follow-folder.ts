import 'server-only'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ask, type Answered, type Question } from './ask'
import { tellOffice } from './live'
import { moveLinks, noteMissing, noteThere } from './moved-folder-repository'
import { joined, stepsOf } from './mount'
import { requireMounted, type Mounted } from './reach'
import type { FileServerTool } from './wire'

const FINDING_MS = 40_000
const LEVELS_LOOKED_THROUGH = 5
const NOT_AGAIN_FOR_MS = 60_000
const FOLLOWED_AT_MOST = 5

/** The folder a question went to lies elsewhere now, and its link leads there: the question has to be asked anew. */
export class FolderMoved extends Error {}

async function lyingAt(session: AuthorizedSession, { server, folder, folderId }: Mounted): Promise<string | null> {
  const own = stepsOf(folder, server.platform)?.[0]
  const shares = server.folders.filter(({ problem }) => problem === null).toSorted((one, other) => Number(other.name === own) - Number(one.name === own))
  for (const { name } of shares) {
    const { result } = await ask(session, server, { tool: 'list', arguments: { folder: name, id: folderId, depth: LEVELS_LOOKED_THROUGH }, timeoutMs: FINDING_MS })
    const found = result.entries.find(({ id }) => id === folderId)
    if (found) return joined(name, found.path)
  }
  return null
}

async function isThere(session: AuthorizedSession, { server, folder }: Mounted): Promise<boolean> {
  try {
    await ask(session, server, { tool: 'list', arguments: { folder, limit: 1 }, timeoutMs: FINDING_MS })
    return true
  } catch (error) {
    if (error instanceof NotFoundError) return false
    throw error
  }
}

async function follow(session: AuthorizedSession, mounted: Mounted): Promise<boolean> {
  const { server, folder, folderId } = mounted
  if (await isThere(session, mounted)) return false
  const to = folderId === null ? null : await lyingAt(session, mounted)
  if (to === null) {
    if (await noteMissing(server, folder, new Date())) await tellOffice(server.organizationId)
    return false
  }
  if (to === folder) return true
  const projects = await moveLinks(server, { from: folder, to, folderId })
  await tellOffice(server.organizationId)
  for (const projectId of projects) {
    await recordAuditEvent({
      organizationId: server.organizationId,
      actor: { userId: session.userId, email: session.email },
      action: 'file_server.folder_followed',
      targetType: 'project',
      targetId: projectId,
      alsoTargets: [{ type: 'file_server', id: server.id }],
      metadata: { from: folder, folder: to },
    })
  }
  return true
}

const looking = new Map<string, Promise<boolean>>()

function followedOnce(session: AuthorizedSession, mounted: Mounted): Promise<boolean> {
  const key = JSON.stringify([mounted.server.id, mounted.folder])
  const known = looking.get(key)
  if (known) return known
  const asked = follow(session, mounted).catch((error: unknown) => {
    if (error instanceof ApiError) return false
    throw error
  })
  looking.set(key, asked)
  const forget = (): void => void looking.delete(key)
  asked.then((moved) => (moved ? forget() : setTimeout(forget, NOT_AGAIN_FOR_MS).unref()), forget)
  return asked
}

/** One question about a linked folder. Where the folder has left its place, its link follows it. Only inside `followingFolders`. */
export async function askIn<Tool extends FileServerTool>(session: AuthorizedSession, mounted: Mounted, question: Question<Tool>, signal?: AbortSignal): Promise<Answered<Tool>> {
  const { server, folder, folderId, missingSince } = mounted
  try {
    const learnsId = folderId === null && question.tool === 'list' && question.arguments.path === undefined
    const answered = await ask(session, server, { ...question, arguments: { ...question.arguments, folder, ...(learnsId ? { with_ids: true } : {}) } }, signal)
    const id = learnsId ? (answered.result as { id?: string }).id ?? null : null
    if (missingSince !== null || id !== null) await noteThere(server, folder, id)
    return answered
  } catch (error) {
    if (error instanceof NotFoundError && !signal?.aborted && (await followedOnce(session, mounted))) throw new FolderMoved()
    throw error
  }
}

/** Asks the project's linked folders, after making sure that this person may see them. Runs again, links read anew, when one turned out to lie elsewhere. */
export async function followingFolders<Result>(session: AuthorizedSession, projectId: string, run: (mounted: Mounted[]) => Promise<Result>): Promise<{ mounted: Mounted[]; result: Result }> {
  let mounted = await requireMounted(session, projectId)
  for (let followed = 0; ; followed += 1) {
    try {
      return { mounted, result: await run(mounted) }
    } catch (error) {
      if (!(error instanceof FolderMoved) || followed === FOLLOWED_AT_MOST) throw error
      mounted = await requireMounted(session, projectId)
    }
  }
}
