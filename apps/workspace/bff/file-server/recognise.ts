import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { bestEffort, bestEffortInBackground } from '@/lib/best-effort'
import { withTenant } from '@/lib/db/tenant-context'
import { contentHashOf } from '@/lib/storage/admission'
import { documentsFromNowhere, keptAmong, pathKeyOf, RECOGNISED, recordKept, type FiledDocument } from './kept-repository'
import { tellOffice } from './live'
import { folded, lastNameOf } from './mount'
import { mountedFor, type Mounted } from './reach'
import { answersNow, filesNamed, identicalAmong, type Content, type ServerCopy } from './server-copies'

const COMPARED_AT_MOST = 12
const DOCUMENTS_AT_ONCE = 1000
/** What is uploaded together is looked for together, and what was just kept from the server has its origin by then. */
const GATHERING_MS = 3_000

export const keyOf = ({ place, path }: ServerCopy): string => pathKeyOf(place.mounted.server, path)

export const contentOf = ({ fileSize, contentHash }: Pick<FiledDocument, 'fileSize' | 'contentHash'>): Content[] =>
  fileSize !== null && contentHash?.startsWith(contentHashOf('')) ? [{ size: fileSize, sha256: contentHash.slice(contentHashOf('').length) }] : []

/** Without the files the project already has as another document. */
export async function unclaimed({ organizationId }: AuthorizedSession, projectId: string, files: readonly ServerCopy[], documentId?: string): Promise<ServerCopy[]> {
  const kept = files.length > 0 ? await keptAmong(organizationId, projectId, files.map(keyOf)) : []
  const claimed = new Set(kept.filter((one) => one.documentId !== documentId).map(({ pathKey }) => pathKey))
  return files.filter((file) => !claimed.has(keyOf(file)))
}

export const laterAmong = (files: readonly ServerCopy[], { modified }: Pick<ServerCopy, 'modified'>): ServerCopy | null => files.find((file) => file.modified > modified) ?? null

export const rememberCopy = ({ organizationId }: AuthorizedSession, projectId: string, documentId: string, { place, path, size, modified, sha256 }: ServerCopy & Content): Promise<void> =>
  recordKept({
    organizationId,
    projectId,
    documentId,
    serverId: place.mounted.server.id,
    serverName: place.mounted.server.name,
    path,
    pathKey: pathKeyOf(place.mounted.server, path),
    size,
    modifiedAt: modified,
    sha256,
    keptBy: RECOGNISED,
  })

async function stillReachable(session: AuthorizedSession, projectId: string, files: readonly ServerCopy[]): Promise<ServerCopy[]> {
  const linked = (await mountedFor(session, projectId)).filter(answersNow)
  return files.filter(({ place: { mounted } }) => linked.some(({ server, folder }) => server.id === mounted.server.id && folder === mounted.folder))
}

/** Links each document to the file of its name and content on the server, unless a later file of that name lies there too: which of them is the plan, only a person knows. */
async function recognise(session: AuthorizedSession, projectId: string, mounted: readonly Mounted[], documents: readonly FiledDocument[]): Promise<number> {
  const { files: found, complete } = await filesNamed(session, mounted, documents.map(({ filename }) => filename))
  if (!complete) return 0
  const files = await unclaimed(session, projectId, found)
  const byName = Map.groupBy(files, ({ path }) => folded(lastNameOf(path)))
  const taken = new Set<string>()
  for (const document of documents) {
    const contents = contentOf(document)
    const free = (byName.get(folded(document.filename)) ?? []).filter((file) => !taken.has(keyOf(file)))
    if (!free.some(({ size }) => size === contents[0]?.size)) continue
    const named = await stillReachable(session, projectId, free)
    const identical = await identicalAmong(session, named, contents, { atMost: COMPARED_AT_MOST })
    if (!identical || laterAmong(named, identical) || (await stillReachable(session, projectId, [identical])).length === 0) continue
    await rememberCopy(session, projectId, document.id, identical)
    taken.add(keyOf(identical))
  }
  return taken.size
}

type Wanted = Set<string> | 'all'
interface Looking {
  session: AuthorizedSession
  projectId: string
  wanted: Wanted
  after: string | null
}

const waiting = new Map<string, Map<string, Looking>>()

async function lookThroughOnePage(looking: Looking): Promise<Looking | null> {
  const { session, projectId, wanted, after } = looking
  const mounted = await mountedFor(session, projectId)
  if (mounted.length === 0) return null
  const documents = await documentsFromNowhere(session.organizationId, projectId, { ids: wanted === 'all' ? null : [...wanted], after, limit: DOCUMENTS_AT_ONCE })
  if (documents.length > 0 && (await recognise(session, projectId, mounted, documents)) > 0) await tellOffice(session.organizationId)
  return documents.length === DOCUMENTS_AT_ONCE ? { ...looking, after: documents[documents.length - 1].id } : null
}

async function lookForAll(organizationId: string, projects: Map<string, Looking>): Promise<void> {
  while (projects.size > 0) {
    await new Promise((resolve) => setTimeout(resolve, GATHERING_MS))
    for (const key of [...projects.keys()]) {
      const looking = projects.get(key)!
      projects.delete(key)
      const left = await bestEffort('looking for documents on the office’s server', () => withTenant(looking.session, () => lookThroughOnePage(looking)))
      if (left && !projects.has(key)) projects.set(key, left)
    }
  }
  waiting.delete(organizationId)
}

export function lookSoon(session: AuthorizedSession, projectId: string, wanted: string | 'all'): void {
  if (!isFileServerEnabled(session)) return
  const { organizationId } = session
  const running = waiting.get(organizationId)
  const projects = running ?? new Map<string, Looking>()
  const key = wanted === 'all' ? `${projectId} all` : projectId
  const before = projects.get(key)?.wanted ?? []
  projects.set(key, { session, projectId, wanted: wanted === 'all' ? 'all' : new Set([...before, wanted]), after: null })
  if (running) return
  waiting.set(organizationId, projects)
  bestEffortInBackground('looking for documents on the office’s server', () => lookForAll(organizationId, projects))
}
