import 'server-only'
import { createHash } from 'node:crypto'
import { BadRequestError, ConflictError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireResourceAccess } from '@/lib/sharing/access'
import { fileAgentDocumentDraft } from '@/lib/documents/agent-document'
import { documentDisplayName, validateDocumentName } from '@/lib/documents/display-name'
import type { DocumentVersionState } from '@/lib/documents/lifecycle-types'
import { listProjectDocuments, DOCUMENT_LIST_LIMIT } from '@/lib/documents/repository'
import { agentDestination } from '@/lib/documents/agent-folder'
import { SCREENED_ONLY } from '@/lib/documents/document-reader'
import type { DocumentListRow } from '@/lib/documents/repository'
import { findConversationInOrg } from './repository'
import { readConversationDraft, readDraftFacts, type ConversationDraftPreview, type DraftFiling } from './draft-preview'
import { draftFileName, draftFileType, filedExtension, type DraftFileType } from './draft-media'
import { fileAgentFileDraft } from '@/lib/documents/agent-file'
import { REFUSED_AGENT_FILE_TYPES } from '@/lib/documents/agent-file-types'
import { findProjectFolder, findRootProjectFolderByName } from '@/lib/projects/folder-service'
import { GENERATED_DOCUMENT_FOLDER_NAME } from '@/lib/documents/generated-folder'
import { documentNameMatchKey } from '@/lib/documents/name-match'
import { fileDraftToPersonalShelf, personalFolderName } from './personal-draft-filing'
import type { FilingRelease } from './restricted-egress'
import { filingReleaseOf } from './confidential-release'
import type { FiledAgentDocumentDraft } from '@/lib/documents/agent-document'
import type { Locale } from '@/i18n/config'
import {
  fileAsRevision,
  legacyFiling,
  readDraftWork,
  recordFiling,
  refile,
  unchangedFiling,
  type RefilingContext,
} from './draft-refiling'

export const MAX_FILING_REF_CHARS = 200
export const MAX_FILING_TITLE_CHARS = 200

function filingSlug(path: string): string {
  const name = path.includes('/') ? path.slice(path.lastIndexOf('/') + 1) : path
  const stem = name.replace(/\.md$/i, '')
  const slug = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'draft'
}

export function normalizeDraftPath(path: string): string {
  return path.trim().replace(/^\/+/, '')
}

function filingHash(conversationId: string, path: string): string {
  return createHash('sha256').update(`${conversationId}\0${path}`).digest('hex').slice(0, 8)
}

export function filingReference(conversationId: string, path: string): string {
  const normalized = normalizeDraftPath(path)
  const raw = `${conversationId}-${filingSlug(normalized)}`
  if (raw.length <= MAX_FILING_REF_CHARS) return raw
  const suffix = `-${filingHash(conversationId, normalized)}`
  return `${raw.slice(0, MAX_FILING_REF_CHARS - suffix.length)}${suffix}`
}

function fallbackTitle(path: string): string {
  const name = path.includes('/') ? path.slice(path.lastIndexOf('/') + 1) : path
  return name.trim() || 'Entwurf'
}

// eslint-disable-next-line no-control-regex -- control characters are what the name loses
const UNSAFE_NAME_CHARACTERS = /[\u0000-\u001f\u007f]/g

export function filingName(input: string, extension: string): string {
  const cleaned = input.replace(UNSAFE_NAME_CHARACTERS, '').replace(/[/\\]+/g, '-').replace(/\s+/g, ' ').trim()
  const suffix = `.${extension}`
  const stem = (cleaned.toLowerCase().endsWith(suffix) ? cleaned.slice(0, -suffix.length) : cleaned)
    .replace(/^[.\s]+/, '')
    .trim()
  const validated = validateDocumentName(stem === '' ? '' : `${stem}${suffix}`)
  if (!validated.ok) throw new BadRequestError('The file name is not usable', { reason: 'invalid-name', name: validated.reason })
  return validated.value
}

type Destination = { kind: 'default' } | { kind: 'chosen'; folderId: string | null }

async function destinationFolderId(
  projectId: string,
  organizationId: string,
  destination: Destination,
): Promise<string | null | undefined> {
  if (destination.kind === 'chosen') return destination.folderId
  return (await findRootProjectFolderByName(projectId, GENERATED_DOCUMENT_FOLDER_NAME, organizationId))?.id
}

async function findSameTitleDocument(
  projectId: string,
  organizationId: string,
  title: string,
  destination: Destination,
): Promise<DocumentListRow | null> {
  const folderId = await destinationFolderId(projectId, organizationId, destination)
  if (folderId === undefined) return null
  const key = documentNameMatchKey(title)
  let offset = 0
  for (;;) {
    const rows = await listProjectDocuments(projectId, organizationId, {
      limit: DOCUMENT_LIST_LIMIT,
      offset,
      reader: SCREENED_ONLY,
    })
    const clash = rows.find((row) => (row.folderId ?? null) === folderId && documentNameMatchKey(documentDisplayName(row)) === key)
    if (clash) return clash
    if (rows.length < DOCUMENT_LIST_LIMIT) return null
    offset += rows.length
  }
}

export interface FileConversationDraftInput {
  path: string
  title?: string
  name?: string
  folderId?: string | null
  folder?: string
  force?: boolean
  as?: 'own' | 'revision'
  overChanges?: boolean
  overNewer?: 'warn' | 'accept'
  changeNote?: string
  release?: boolean
  locale?: Locale
  actingHuman?: false
}

export type DraftFilingOutcome = 'filed' | 'unchanged' | 'updated' | 'revised'

export interface FiledConversationDraft {
  documentId: string
  versionId: string
  state: DocumentVersionState
  alreadyFiled: boolean
  folderId: string | null
  folderName: string | null
  outcome: DraftFilingOutcome
  versionNumber: number | null
  draftVersion: number
  revisionOf: { documentId: string; name: string } | null
}

async function folderNameOf(projectId: string, organizationId: string, folderId: string | null): Promise<string | null> {
  if (folderId === null) return null
  return (await findProjectFolder(projectId, folderId, organizationId))?.name ?? null
}

function refuseUnfileable(type: DraftFileType): void {
  if (type.filing !== 'refused') return
  throw new UnprocessableError(
    REFUSED_AGENT_FILE_TYPES[type.contentType] ??
      'Only Word, Excel, PowerPoint, PDF, SVG, PNG and Markdown drafts can be filed into the project.',
    { reason: 'not-fileable', format: type.format, extension: type.extension },
  )
}

interface FilingTarget {
  session: AuthorizedSession
  conversationId: string
  projectId: string
  path: string
  ref: string
  title: string
  name?: string
  folderId?: string | null
  request?: Request
  locale?: Locale
  release?: FilingRelease
  actingHuman?: false
}

async function fileDraftContent(target: FilingTarget, type: DraftFileType): Promise<FiledAgentDocumentDraft> {
  const common = {
    op: 'file' as const,
    session: target.session,
    projectId: target.projectId,
    ref: target.ref,
    title: target.title,
    folderId: target.folderId,
    request: target.request,
    actingHuman: target.actingHuman,
    originConversationId: target.conversationId,
    locale: target.locale,
    release: target.release,
  }
  const work = await readDraftWork(target.session, target.conversationId, target.path, type)
  if (work.kind === 'file') {
    return fileAgentFileDraft({
      ...common,
      filename: target.name ?? draftFileName(target.path),
      contentType: work.file.contentType,
      bytes: work.file.bytes,
    })
  }
  return fileAgentDocumentDraft({ ...common, content: work.content })
}

async function destinationOf(
  context: RefilingContext,
  input: FileConversationDraftInput,
): Promise<string | null | undefined> {
  if (input.folderId !== undefined) {
    if (input.folder !== undefined) {
      throw new BadRequestError('Give either folderId or folder, not both', { reason: 'two-folders' })
    }
    return input.folderId
  }
  return agentDestination(context.session, context.projectId, {
    folder: input.folder,
    sourceDocumentId: context.facts.derivedFrom?.documentId,
  })
}

async function fileNew(
  context: RefilingContext,
  input: FileConversationDraftInput,
  ref: string,
): Promise<FiledConversationDraft> {
  const { session, conversationId, projectId, path, type, facts } = context
  const title =
    input.name === undefined ? (input.title ?? '').trim() || fallbackTitle(path) : filingName(input.name, filedExtension(type))
  if (title.length > MAX_FILING_TITLE_CHARS) throw new BadRequestError('Title is too long')
  const folderId = await destinationOf(context, input)
  const destination: Destination = folderId === undefined ? { kind: 'default' } : { kind: 'chosen', folderId }

  if (!input.force) {
    const clash = await findSameTitleDocument(projectId, session.organizationId, title, destination)
    if (clash) {
      throw new ConflictError('A document with this title is already in the folder it would be filed into', {
        reason: 'same-name',
        documentId: clash.id,
        displayName: documentDisplayName(clash),
      })
    }
  }

  const filed = await fileDraftContent(
    {
      session,
      conversationId,
      projectId,
      path,
      ref,
      title,
      name: input.name === undefined ? undefined : title,
      folderId,
      request: context.request,
      locale: context.locale,
      release: context.release,
      actingHuman: context.actingHuman,
    },
    type,
  )
  await recordFiling(context, filed.documentId, filed.version)
  return {
    documentId: filed.documentId,
    versionId: filed.version.id,
    state: filed.version.state,
    alreadyFiled: filed.alreadyFiled,
    folderId: filed.folderId,
    folderName: await folderNameOf(projectId, session.organizationId, filed.folderId),
    outcome: filed.alreadyFiled ? 'unchanged' : 'filed',
    versionNumber: filed.version.versionNumber ?? null,
    draftVersion: facts.version,
    revisionOf: null,
  }
}

function ownReference(ref: string, filedDocumentId: string): string {
  const suffix = `-${createHash('sha256').update(filedDocumentId).digest('hex').slice(0, 8)}`
  return `${ref.slice(0, MAX_FILING_REF_CHARS - suffix.length)}${suffix}`
}

export async function fileConversationDraft(
  session: AuthorizedSession,
  conversationId: string,
  input: FileConversationDraftInput,
  request?: Request,
): Promise<FiledConversationDraft> {
  await requireResourceAccess(session, 'conversation', conversationId, 'viewer')

  const conversation = await findConversationInOrg(conversationId, session.organizationId)
  if (!conversation) throw new NotFoundError()
  const path = normalizeDraftPath(input.path)
  const type = draftFileType(path)
  refuseUnfileable(type)

  const facts = await readDraftFacts(session, conversationId, path)
  const ref = filingReference(conversationId, path)
  const release = filingReleaseOf(session, input.release === true, request)
  if (!conversation.projectId) {
    if (input.actingHuman === false) {
      throw new UnprocessableError('This conversation has no project, so a draft cannot be filed into project files', {
        reason: 'no-project',
      })
    }
    return fileDraftToPersonalShelf(
      { session, conversationId, path, type, facts, request, locale: input.locale, release },
      input,
      ref,
      filingName,
    )
  }
  const projectId = conversation.projectId
  const context: RefilingContext = {
    session,
    conversationId,
    projectId,
    path,
    type,
    facts,
    request,
    locale: input.locale,
    release,
    actingHuman: input.actingHuman,
  }

  const nameOf = (folderId: string | null) => folderNameOf(projectId, session.organizationId, folderId)
  if (input.as === 'revision') return fileAsRevision(context, input, nameOf)
  const filed = facts.filing ?? (await legacyFiling(context, ref))
  if (filed && input.as !== 'own') {
    const refiled = await refile(context, filed, input, nameOf)
    if (refiled) return refiled
    return fileNew(context, input, ownReference(ref, filed.documentId))
  }
  return fileNew(context, input, filed ? ownReference(ref, filed.documentId) : ref)
}

export type StandingFiling = Omit<FiledConversationDraft, 'draftVersion'> & { draftVersion?: number }

export type DraftWithFiling = Omit<ConversationDraftPreview, 'filing'> & { filing: StandingFiling | null }

async function standingFiling(
  session: AuthorizedSession,
  conversationId: string,
  path: string,
  recorded: DraftFiling | null,
): Promise<StandingFiling | null> {
  const conversation = await findConversationInOrg(conversationId, session.organizationId)
  if (!conversation) throw new NotFoundError()
  const { projectId } = conversation
  const filed =
    recorded ??
    (projectId
      ? await legacyFiling(
          { session, conversationId, projectId, type: draftFileType(path) },
          filingReference(conversationId, path),
        )
      : null)
  if (!filed) return null
  const nameOf = (folderId: string | null) =>
    projectId ? folderNameOf(projectId, session.organizationId, folderId) : personalFolderName(session, folderId)
  try {
    const { draftVersion, ...place } = await unchangedFiling(session, filed, filed.filedAtVersion, nameOf)
    return draftVersion > 0 ? { ...place, draftVersion } : place
  } catch (error) {
    if (error instanceof NotFoundError) return null
    throw error
  }
}

export async function readDraftWithFiling(
  session: AuthorizedSession,
  conversationId: string,
  path: string,
): Promise<DraftWithFiling> {
  const draft = await readConversationDraft(session, conversationId, path)
  return { ...draft, filing: await standingFiling(session, conversationId, normalizeDraftPath(path), draft.filing) }
}
