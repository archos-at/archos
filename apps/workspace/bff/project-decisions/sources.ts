import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { atLeast } from '@/lib/authz/folder-access-rule'
import { getProjectFolderAccess, isFolderOpenToProject } from '@/lib/authz/folder-access'
import type { Document } from '@/lib/db/schema/documents'
import type { ProjectDecisionRow, ProjectDecisionSourceRow } from '@/lib/db/schema/project-decisions'
import { getAccessibleDocument } from '@/lib/documents/access'
import { documentTitle } from '@/lib/documents/display-name'
import { isPage } from '@/lib/pages/page-document'
import { keepAsItReads } from '@/lib/pages/settle'
import type { DecisionScope, NewDecisionSource } from './repository'
import { documentsAttached, stateKey, versionsOfStates, type AttachedDocument } from './sources-repository'
import type { DecisionDocumentState } from './vocabulary'
import type { DecisionSourceView } from './wire'

async function documentOfProject(session: AuthorizedSession, { projectId }: DecisionScope, documentId: string): Promise<Document> {
  const document = await getAccessibleDocument(session, documentId)
  if (document.scope !== 'project' || document.projectId !== projectId) throw new NotFoundError('No document of this project has that id.')
  return document
}

export const nameToAttach = async (session: AuthorizedSession, scope: DecisionScope, documentId: string): Promise<string> =>
  documentTitle(await documentOfProject(session, scope, documentId))

/**
 * A document as it is attached: its name and the state it is in are kept, so that a later one shows. A page somebody just
 * wrote in is kept as it reads at that moment: the version from two minutes ago would prove something else.
 */
export async function documentToAttach(session: AuthorizedSession, scope: DecisionScope, documentId: string) {
  const found = await documentOfProject(session, scope, documentId)
  if (isPage(found)) await keepAsItReads(found)
  const document = isPage(found) ? await documentOfProject(session, scope, documentId) : found
  const source: Omit<NewDecisionSource, 'label' | 'quote'> = {
    documentId: document.id,
    documentName: documentTitle(document),
    documentKind: isPage(document) ? 'page' : 'file',
    contentHash: document.contentHash,
  }
  return { source, folderId: document.folderId }
}

/** Whether not everybody in the project may open the folder it lies in. */
export const liesRestricted = async ({ organizationId, projectId }: DecisionScope, folderId: string | null): Promise<boolean> =>
  !(await isFolderOpenToProject(organizationId, projectId, folderId))

interface Seen {
  readonly state: DecisionDocumentState | null
  readonly document?: AttachedDocument
  readonly versionId: string | null
}
export type SeenSources = ReadonlyMap<string, Seen>

const WORDS_ALONE: Seen = { state: null, versionId: null }

/** How each document stands now for this reader. */
export async function seenSources(session: AuthorizedSession, scope: DecisionScope, sources: readonly ProjectDecisionSourceRow[]): Promise<SeenSources> {
  const pointing = sources.flatMap(({ documentId, contentHash }) => (documentId ? [{ documentId, contentHash }] : []))
  if (pointing.length === 0) return new Map(sources.map((source) => [source.id, source.documentName === null ? WORDS_ALONE : { state: 'deleted', versionId: null }]))
  const [access, documents] = await Promise.all([
    getProjectFolderAccess(session, scope.projectId, ''),
    documentsAttached(scope, session.userId, pointing.map((one) => one.documentId)),
  ])
  const stateOf = (source: ProjectDecisionSourceRow): DecisionDocumentState => {
    const document = source.documentId === null ? undefined : documents.get(source.documentId)
    if (source.documentId === null) return 'deleted'
    if (!document?.screened || !atLeast(access.levelOf(document.folderId), 'read')) return 'no-access'
    if (document.inBin) return 'in-bin'
    if (!access.isVisible(document.folderId)) return 'no-access'
    return source.contentHash !== null && document.contentHash !== null && source.contentHash !== document.contentHash ? 'changed' : 'here'
  }
  const states = new Map(sources.map((source) => [source.id, source.documentName === null ? null : stateOf(source)]))
  const versions = await versionsOfStates(
    scope,
    sources.flatMap(({ id, documentId, contentHash }) => (states.get(id) === 'changed' && documentId && contentHash ? [{ documentId, contentHash }] : []))
  )
  return new Map(
    sources.map(({ id, documentId, contentHash }) => [
      id,
      {
        state: states.get(id) ?? null,
        document: documentId === null ? undefined : documents.get(documentId),
        versionId: states.get(id) === 'changed' && documentId && contentHash ? (versions.get(stateKey(documentId, contentHash)) ?? null) : null,
      },
    ])
  )
}

export interface SourceReader {
  readonly userId: string
  readonly nameOf: (userId: string) => string | null
  /** The decision itself is open to a change of what lies with it. */
  readonly writes: boolean
  readonly leads: boolean
}

const peopleNamed = (row: ProjectDecisionRow): (string | null)[] => [row.createdBy, row.askedUserId, row.decidedByUserId, row.confirmedBy]

/** After a deletion the words stay for everybody only if everybody could open it to the end. */
const readsWords = (source: ProjectDecisionSourceRow, { state }: Seen, row: ProjectDecisionRow, userId: string): boolean => {
  if (state === null) return true
  if (state === 'no-access') return false
  return state !== 'deleted' || source.openToProject || peopleNamed(row).includes(userId)
}

export function sourceView(source: ProjectDecisionSourceRow, seen: Seen, row: ProjectDecisionRow, reader: SourceReader): DecisionSourceView {
  const { state, document, versionId } = seen
  const reads = readsWords(source, seen, row, reader.userId)
  const opens = state === 'here' || state === 'changed'
  const answersFor = [source.addedBy, row.confirmedBy, ...(row.status === 'confirmed' ? [] : [row.createdBy])]
  return {
    id: source.id,
    label: source.label,
    quote: reads ? source.quote : null,
    documentName: reads ? (opens && document ? documentTitle(document) : source.documentName) : null,
    documentId: opens ? source.documentId : null,
    kind: reads ? source.documentKind : null,
    state,
    changedAt: state === 'changed' ? (document?.changedAt.toISOString() ?? null) : null,
    versionId,
    addedByName: reader.nameOf(source.addedBy),
    addedAt: source.createdAt.toISOString(),
    mayTakeOff: reader.writes && state !== null && source.quote === null && (reader.leads || answersFor.includes(reader.userId)),
  }
}
