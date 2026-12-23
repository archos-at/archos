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
import { cannotTell, resultOf, type StandsAlone } from './stands-alone'
import type { AskReason } from './wire'

const bodyOf = ({ body }: OperationInput): Record<string, unknown> => (isRecord(body) ? body : {})
const idOf = ({ params }: Pick<OperationInput, 'params'>): string => params?.id ?? ''
const compared = (asAsked: boolean) => resultOf(asAsked ? [] : [{ code: 'not_as_asked' }])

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
    weigh: async (_session, input) => ({
      asks: [],
      facts: { creates: 'folder', atRoot: !bodyOf(input).parentId },
      wayBack: (made) => ({ operation: undo, input: { params: { ...input.params, folderId: made ?? '' } } }),
    }),
    measure: async (session, input, made) => {
      if (!made) return cannotTell
      const [folder, empty] = await Promise.all([
        inTenant(session, () => findShelfFolder(shelfOf(session, input), session.organizationId, made)),
        isEmptyFolder(session, made),
      ])
      const { name, parentId = null } = bodyOf(input)
      return compared(empty && folder?.name === String(name).trim() && (folder.parentId ?? null) === parentId)
    },
  }
}

export const projectFolderStandsAlone = folderStandsAlone((_session, input) => projectShelf(idOf(input)), 'project-folder-delete')
export const ownFolderStandsAlone = folderStandsAlone((session) => personalShelf(session.userId), 'personal-shelf-folder-delete')

/** The office's own shelf is everybody's, so what changes there is asked. */
const ofTheOffice = (document: Document): AskReason[] => (document.scope === 'office_shelf' ? [{ code: 'changes_for_office' }] : [])

export const renameStandsAlone: StandsAlone = {
  weigh: async (session, input) => {
    const document = await getAccessibleDocument(session, idOf(input), 'write')
    const { id, displayName, filename } = document
    return {
      asks: ofTheOffice(document),
      facts: { was: displayName ?? filename },
      wayBack: () => ({ operation: 'document-rename', input: { params: { id }, body: { displayName } } }),
    }
  },
  measure: async (session, input) => {
    const document = await getAccessibleDocument(session, idOf(input), 'read')
    const { displayName } = bodyOf(input)
    const asked = typeof displayName === 'string' ? validateDocumentName(displayName) : null
    return compared((document.displayName ?? document.filename) === (asked?.ok ? asked.value : document.filename))
  },
}

async function keepsItsReaders(session: AuthorizedSession, shelf: DocumentShelf | null, from: string | null, to: string | null): Promise<boolean> {
  if (shelf?.kind !== 'project') return shelf?.kind === 'personal'
  const project = await findProjectInOrg(shelf.projectId, session.organizationId)
  if (!project) return false
  const access = await getProjectFolderAccess(session, shelf.projectId, project.collectionName)
  return access.collectionFor(from) === access.collectionFor(to)
}

export const moveStandsAlone: StandsAlone = {
  weigh: async (session, input) => {
    const document = await getAccessibleDocument(session, idOf(input), 'write')
    const { folderId, onConflict } = bodyOf(input)
    const from = document.folderId
    const to = typeof folderId === 'string' ? folderId : null
    const asks = ofTheOffice(document)
    if (asks.length === 0 && !(await keepsItsReaders(session, documentShelf(document), from, to))) asks.push({ code: 'changes_readers' })
    if (onConflict !== undefined) asks.push({ code: 'renames_on_clash' })
    return {
      asks,
      facts: { from, to },
      wayBack: () => ({ operation: 'document-move', input: { params: { id: document.id }, body: { folderId: from, expectedFolderId: to } } }),
    }
  },
  measure: async (session, input) => {
    const document = await getAccessibleDocument(session, idOf(input), 'read')
    return compared(document.folderId === (bodyOf(input).folderId ?? null))
  },
}

export const taskStandsAlone: StandsAlone = {
  weigh: async (_session, input) => {
    const { scheduleCron, dueAt } = bodyOf(input)
    const runsLater = Boolean(scheduleCron) || Boolean(dueAt)
    return {
      asks: runsLater ? [{ code: 'comes_back' }] : [],
      facts: { creates: 'task', runsLater },
      wayBack: (made) => ({ operation: 'task-delete', input: { params: { ...input.params, taskId: made ?? '' } } }),
    }
  },
  measure: async (session, input, made) => {
    if (!made) return cannotTell
    const task = await getJob(session, idOf(input), made)
    const untouched = task.lastRunAt === null && task.updatedAt === task.createdAt
    return compared(untouched && task.name === String(bodyOf(input).name).trim() && task.scheduleCron === null && task.dueAt === null)
  },
}

export const savedSearchStandsAlone: StandsAlone = {
  weigh: async (_session, input) => {
    const shared = bodyOf(input).shared === true
    return {
      asks: shared ? [{ code: 'changes_for_office' }] : [],
      facts: { creates: 'saved search', shared },
      wayBack: (made) => ({ operation: 'saved-search-delete', input: { params: { id: made ?? '' } } }),
    }
  },
  measure: async (session, input, made) => {
    if (!made) return cannotTell
    const [kept] = await inTenant(session, () =>
      getDb()
        .select({ name: savedSearches.name, shared: savedSearches.shared })
        .from(savedSearches)
        .where(and(eq(savedSearches.organizationId, session.organizationId), eq(savedSearches.ownerUserId, session.userId), eq(savedSearches.id, made)))
        .limit(1)
    )
    return compared(kept?.name === String(bodyOf(input).name).trim() && kept.shared === false)
  },
}
