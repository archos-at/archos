import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import type { OperationInput } from '@/lib/agent-api/dispatch'
import { isRecord } from '@/lib/agent-api/json-record'
import { getProjectFolderAccess } from '@/lib/authz/folder-access'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getDb } from '@/lib/db'
import { documents, type Document } from '@/lib/db/schema/documents'
import { projectFolders } from '@/lib/db/schema/project-folders'
import { savedSearches } from '@/lib/db/schema/saved-searches'
import { withTenant } from '@/lib/db/tenant-context'
import { getAccessibleDocument } from '@/lib/documents/access'
import { validateDocumentName } from '@/lib/documents/display-name'
import { documentShelf, personalShelf, projectShelf, type DocumentShelf } from '@/lib/documents/shelf'
import { findShelfFolder } from '@/lib/documents/shelf-folders'
import { getJob } from '@/lib/jobs/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { nothingChanged, resultOf } from './decide'
import { findWorkMode } from './repository'
import { ownerOf } from './service'
import type { StandsAlone, Weighed } from './stands-alone'
import type { AskReason, StoredCall } from './wire'

const bodyOf = ({ body }: OperationInput): Record<string, unknown> => (isRecord(body) ? body : {})
const idOf = ({ params }: Pick<OperationInput, 'params'>): string => params?.id ?? ''

/** The id of the one thing an answer says it made. */
function madeIn(answer: unknown, key: string): string | null {
  const made = isRecord(answer) ? answer[key] : undefined
  return isRecord(made) && typeof made.id === 'string' ? made.id : null
}

const compared = (asked: boolean, wayBack?: StoredCall) => ({ ...resultOf(asked ? [] : [{ code: 'not_as_asked' }]), ...(wayBack ? { wayBack } : {}) })

const inTenant = <T>({ organizationId, userId }: AuthorizedSession, read: () => PromiseLike<T>) => withTenant({ organizationId, userId }, read)

async function isEmptyFolder(session: AuthorizedSession, folderId: string): Promise<boolean> {
  const mine = eq(documents.organizationId, session.organizationId)
  const [file, inner] = await inTenant(session, () =>
    Promise.all([
      getDb().select({ id: documents.id }).from(documents).where(and(mine, eq(documents.folderId, folderId))).limit(1),
      getDb()
        .select({ id: projectFolders.id })
        .from(projectFolders)
        .where(and(eq(projectFolders.organizationId, session.organizationId), eq(projectFolders.parentId, folderId), isNull(projectFolders.deletedAt)))
        .limit(1),
    ])
  )
  return file.length === 0 && inner.length === 0
}

function folderStandsAlone(shelfOf: (session: AuthorizedSession, input: OperationInput) => DocumentShelf, undo: string): StandsAlone {
  return {
    weigh: async (_session, input) => ({ asks: [], facts: { creates: 'folder', atRoot: !bodyOf(input).parentId, back: 'whole' } }),
    measure: async (session, input, answer) => {
      const folderId = madeIn(answer, 'folder')
      if (!folderId) return nothingChanged
      const folder = await inTenant(session, () => findShelfFolder(shelfOf(session, input), session.organizationId, folderId))
      const { name, parentId = null } = bodyOf(input)
      const asAsked = folder?.name === String(name).trim() && (folder.parentId ?? null) === parentId
      return compared(asAsked, { operation: undo, input: { params: { ...input.params, folderId } } })
    },
    mayGoBack: async (session, _input, { input }) => isEmptyFolder(session, input.params?.folderId ?? ''),
  }
}

export const projectFolderStandsAlone = folderStandsAlone((_session, input) => projectShelf(idOf(input)), 'project-folder-delete')
export const ownFolderStandsAlone = folderStandsAlone((session) => personalShelf(session.userId), 'personal-shelf-folder-delete')

/** The office's own shelf is everybody's, so what changes there is asked. */
const ofTheOffice = (document: Document): AskReason[] => (document.scope === 'office_shelf' ? [{ code: 'changes_for_office' }] : [])

const shownName = ({ displayName, filename }: Pick<Document, 'displayName' | 'filename'>): string => displayName ?? filename

export const renameStandsAlone: StandsAlone = {
  weigh: async (session, input) => {
    const document = await getAccessibleDocument(session, idOf(input), 'write')
    return {
      asks: ofTheOffice(document),
      facts: { was: shownName(document), contentUntouched: true, back: 'whole' },
      wayBack: { operation: 'document-rename', input: { params: { id: document.id }, body: { displayName: document.displayName } } },
    }
  },
  measure: async (session, input) => {
    const document = await getAccessibleDocument(session, idOf(input), 'read')
    const { displayName } = bodyOf(input)
    const asked = typeof displayName === 'string' ? validateDocumentName(displayName) : null
    return compared(shownName(document) === (asked?.ok ? asked.value : document.filename))
  },
  mayGoBack: async (session, input) => {
    const document = await getAccessibleDocument(session, idOf(input), 'read')
    const { displayName } = bodyOf(input)
    return shownName(document) === (typeof displayName === 'string' ? displayName.trim() : document.filename)
  },
}

async function keepsItsReaders(session: AuthorizedSession, shelf: DocumentShelf, from: string | null, to: string | null): Promise<boolean> {
  if (shelf.kind !== 'project') return shelf.kind === 'personal'
  const project = await findProjectInOrg(shelf.projectId, session.organizationId)
  if (!project) return false
  const access = await getProjectFolderAccess(session, shelf.projectId, project.collectionName)
  return access.collectionFor(from) === access.collectionFor(to)
}

async function weighMove(session: AuthorizedSession, input: OperationInput): Promise<Weighed> {
  const document = await getAccessibleDocument(session, idOf(input), 'write')
  const { folderId = null, onConflict } = bodyOf(input)
  const to = typeof folderId === 'string' ? folderId : null
  const shelf = documentShelf(document)
  const asks = ofTheOffice(document)
  if (asks.length === 0 && (!shelf || !(await keepsItsReaders(session, shelf, document.folderId, to)))) asks.push({ code: 'changes_readers' })
  if (onConflict !== undefined) asks.push({ code: 'renames_on_clash' })
  return {
    asks,
    facts: { from: document.folderId, to, sameReaders: asks.length === 0, back: 'whole' },
    wayBack: { operation: 'document-move', input: { params: { id: document.id }, body: { folderId: document.folderId, expectedFolderId: to } } },
  }
}

export const moveStandsAlone: StandsAlone = {
  weigh: weighMove,
  measure: async (session, input) => {
    const document = await getAccessibleDocument(session, idOf(input), 'read')
    return compared(document.folderId === (bodyOf(input).folderId ?? null))
  },
}

export const taskStandsAlone: StandsAlone = {
  weigh: async (_session, input) => {
    const { scheduleCron, dueAt } = bodyOf(input)
    const runsLater = Boolean(scheduleCron) || Boolean(dueAt)
    return { asks: runsLater ? [{ code: 'comes_back' }] : [], facts: { creates: 'task', runsLater, back: 'whole' } }
  },
  measure: async (session, input, answer) => {
    const taskId = madeIn(answer, 'task')
    if (!taskId) return nothingChanged
    const task = await getJob(session, idOf(input), taskId)
    const asAsked = task.name === String(bodyOf(input).name).trim() && task.scheduleCron === null && task.dueAt === null
    return compared(asAsked, { operation: 'task-delete', input: { params: { ...input.params, taskId } } })
  },
  mayGoBack: async (session, input, wayBack) => {
    const task = await getJob(session, idOf(input), wayBack.input.params?.taskId ?? '')
    return task.lastRunAt === null && task.updatedAt === task.createdAt
  },
}

export const savedSearchStandsAlone: StandsAlone = {
  weigh: async (_session, input) => {
    const shared = bodyOf(input).shared === true
    return { asks: shared ? [{ code: 'changes_for_office' }] : [], facts: { creates: 'saved search', shared, back: 'whole' } }
  },
  measure: async (session, input, answer) => {
    const id = madeIn(answer, 'savedSearch')
    if (!id) return nothingChanged
    const [kept] = await inTenant(session, () =>
      getDb()
        .select({ name: savedSearches.name, shared: savedSearches.shared })
        .from(savedSearches)
        .where(and(eq(savedSearches.organizationId, session.organizationId), eq(savedSearches.ownerUserId, session.userId), eq(savedSearches.id, id)))
        .limit(1)
    )
    return compared(kept?.name === String(bodyOf(input).name).trim() && kept.shared === false, { operation: 'saved-search-delete', input: { params: { id } } })
  },
}

/** Going back to being asked needs no question; it matters only while the switch stands on `report`. */
export const askingAgainStandsAlone: StandsAlone = {
  weigh: async (_session, input) => ({
    asks: bodyOf(input).mode === 'ask' ? [] : [{ code: 'decides_in_your_name' }],
    facts: { asksMore: bodyOf(input).mode === 'ask' },
    wayBack: { operation: 'work-mode-set', input: { body: { mode: 'report' } } },
  }),
  measure: async (session, input) => compared((await findWorkMode(ownerOf(session)))?.mode === bodyOf(input).mode),
}
