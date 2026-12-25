import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { BadRequestError, isApiError } from '@/lib/api/api-error'
import { filesCopy } from '@/i18n/namespaces/files'
import { getTranslations } from '@/i18n/server'
import { AGENT_KIND } from '@/lib/agent-kind'
import type { AuthorizedSession } from '@/lib/auth/types'
import { followPassages, type FollowPassages } from '@/lib/annotations/passage-marks'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { bestEffortInBackground } from '@/lib/best-effort'
import { PRODUCT_NAME } from '@/lib/brand'
import { requireMayFileFrom } from '@/lib/conversations/restricted-egress'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { requireMayWriteFromConversation } from '@/lib/documents/conversation-write'
import { documentDisplayName, documentTitle, storedUnder } from '@/lib/documents/display-name'
import { renameDocument } from '@/lib/documents/document-edits'
import { draftBirthOf, draftWriter, type DraftWriter } from '@/lib/documents/draft-writer'
import { createDocumentVersion } from '@/lib/documents/lifecycle'
import { findDocumentVersionTransition } from '@/lib/documents/lifecycle-types'
import { fileOf } from '@/lib/documents/file-of'
import { readNewestFile } from '@/lib/documents/read-newest-file'
import { documentShelf, shelfKey, type DocumentShelf } from '@/lib/documents/shelf'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { shelfCollectionName } from '@/lib/documents/shelf-collection'
import { uploadToShelf } from '@/lib/documents/shelf-upload'
import { uploadKeyIn } from '@/lib/documents/upload-key'
import { requireTransitionPermission } from '@/lib/documents/version-transition-rules'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { copyNameOf } from '@/lib/projects/document-copy-runs/naming'
import { publishToDocumentRoom } from '@/lib/realtime/document-channel'
import { describeResource } from '@/lib/sharing/registry'
import { mailThreadsOfDocuments } from '@/lib/mail-thread/document-threads'
import { resolvePeople } from '@/lib/sharing/directory'
import { forgetFile, storeFile } from '@/lib/storage/admission'
import { inPool } from '@/lib/utils/in-pool'
import { withCheckedCitations } from './agent-citations'
import { discardedDraft, rewrittenDraft, startedDraft } from './draft-version'
import { iconOfFetched, takeOverChange, takeOverPage } from './fetched-page'
import { fitForPageTitle } from './page-limits'
import { changedBehindMask, changedText, changeRefused, type ChangedText } from './page-change'
import { isPage, PAGE_CONTENT_TYPE, PAGE_EXTENSION } from './page-document'
import { documentsLinkedIn, EMPTY_PAGE_TEXT, storedPageText, wholePageText } from './page-text'
import { PAGE_CHANGED, type ArrangePageRequest, type CreatePageRequest, type EditPageRequest, type EditRefusal, type LeftOut, type PageRef, type PageSaved, type PageView, type ReadPage, type SavePageRequest } from './page-wire'
import { arrangePageIn, insertPage, listChildPageIds, listLinkedDocumentIds, listPagesAmong, passScreening, recordPageEdit, replacePageLinks, type LastEdit } from './repository'
import { holdsOn, maskedForAgent } from './screening'
import { settleDraft, settlesAfter } from './settle'
import { agentEditView, readWorkingCopy, storedText, workingCopyOf, writtenBy, type WorkingCopy } from './working-copy'

export const WRITE_ATTEMPTS = 4
const LINKS_SHOWN = 100
const ACCESS_CHECKS_AT_ONCE = 8

const refuses = (error: unknown): boolean => error instanceof NotFoundError || error instanceof ForbiddenError || error instanceof ConflictError

export const isWikiPage = async (document: Document): Promise<boolean> =>
  isPage(document) && !(await mailThreadsOfDocuments(document.organizationId, [document.id])).has(document.id)

async function openPage(session: AuthorizedSession, documentId: string, access: 'read' | 'write'): Promise<Document> {
  const document = await getAccessibleDocument(session, documentId, access)
  if (!(await isWikiPage(document))) throw new NotFoundError('This document is not a page')
  return document
}

export const requirePage = (session: AuthorizedSession, documentId: string): Promise<Document> => openPage(session, documentId, 'read')

export async function requirePageToWrite(session: AuthorizedSession, documentId: string, writer: DraftWriter): Promise<Document> {
  const document = await openPage(session, documentId, 'write')
  if (document.lifecycle === 'archived') throw new ConflictError('This page is archived; bring it back before you change it', { reason: 'archived' })
  if (document.status === 'quarantined') throw new ConflictError('This page is held by the upload screening', { reason: 'held' })
  const transition = findDocumentVersionTransition(null, 'none', 'create')
  if (transition) await requireTransitionPermission(session, document, transition)
  draftBirthOf(writer)
  if (writer.by === 'agent' && writer.origin) await requireMayWriteFromConversation(session, document, writer.origin)
  return document
}

const OPEN_DRAFT: EditRefusal = { reason: 'open-draft', message: 'Someone has an open draft of this page that is not finished; it is theirs to file or discard first' }
const HELD_BACK: EditRefusal = { reason: 'held', message: 'The page holds text the office’s upload screening keeps back; a person takes it out first' }

export function standingRefusal({ standing, page }: WorkingCopy, writer: DraftWriter): (EditRefusal & { next?: 'withdraw' }) | null {
  if (standing === 'in_review') return { reason: 'in-review', message: 'This page is in review; withdraw the review before you change it', next: 'withdraw' }
  if (writer.by === 'person') return null
  if (standing === 'draft') return OPEN_DRAFT
  return standing === 'typing' && page?.held?.length ? HELD_BACK : null
}

export const refusedAs = ({ message, ...details }: EditRefusal & { next?: string }): ConflictError => new ConflictError(message, details)

export const keptChanging = (): ConflictError => new ConflictError('The page kept changing while this was being written; try again', { reason: 'busy' })

async function editRefusal(session: AuthorizedSession, working: WorkingCopy, writer: DraftWriter): Promise<EditRefusal | null> {
  try {
    await requirePageToWrite(session, working.document.id, writer)
  } catch (error) {
    if (!isApiError(error) || error.status >= 500) throw error
    const { reason } = (error.details ?? {}) as { reason?: unknown }
    if (typeof reason === 'string') return { reason, message: error.message }
    if (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN') return { reason: 'no-right', message: 'The person may open this page but not change it' }
    return { reason: error.code.toLowerCase(), message: error.message }
  }
  const refusal = standingRefusal(working, writer)
  return refusal && { reason: refusal.reason, message: refusal.message }
}

function refOf(document: Document, icon: string | null): PageRef {
  return {
    id: document.id,
    title: documentTitle(document),
    icon,
    href: describeResource('document').deepLink(document.id, {
      projectId: document.projectId ?? undefined,
      collectionName: document.collectionName,
    }),
  }
}

export async function refsFor(session: AuthorizedSession, documentIds: readonly string[]): Promise<Map<string, PageRef>> {
  const ids = [...new Set(documentIds)]
  const icons = new Map((await listPagesAmong(ids, session.organizationId)).map(({ documentId, icon }) => [documentId, icon]))
  const refs = await inPool(ids, ACCESS_CHECKS_AT_ONCE, async (id) => {
    try {
      return refOf(await getAccessibleDocument(session, id, 'read'), icons.get(id) ?? null)
    } catch (error) {
      if (refuses(error)) return null
      throw error
    }
  })
  return new Map(refs.filter((ref): ref is PageRef => ref !== null).map((ref) => [ref.id, ref]))
}

const inOrder = (ids: readonly string[], refs: Map<string, PageRef>): PageRef[] => ids.flatMap((id) => refs.get(id) ?? [])

export async function readWikiPage(session: AuthorizedSession, documentId: string): Promise<ReadPage> {
  const document = await requirePage(session, documentId)
  const writer = await draftWriter()
  if (writer.by !== 'person') await refuseLicensedFileForAgent(session, documentId)
  const { organizationId } = session
  const { working, parentId, found } = await readWorkingCopy(document, async (read) => {
    const parent = read.page?.parentDocumentId ?? null
    const asked = Promise.all([
      storedText(organizationId, read.fileId),
      agentEditView(read),
      listLinkedDocumentIds(documentId, organizationId, LINKS_SHOWN),
      listChildPageIds(documentId, organizationId, LINKS_SHOWN),
      writer.by === 'person' && parent ? listChildPageIds(parent, organizationId, LINKS_SHOWN) : [],
      editRefusal(session, read, writer),
    ])
    return { working: read, parentId: parent, found: await asked }
  })
  const { page, draft, standing } = working
  const [text, agentEdit, linked, childIds, siblingIds, refusal] = found
  const [refs, edited] = await Promise.all([
    refsFor(session, [...linked.links, ...linked.linkedFrom, ...childIds, ...siblingIds, ...(parentId ? [parentId] : [])]),
    lastEditShown(document, page),
  ])
  await recordDocumentAccess(session, document, 'version', draft ? { versionId: draft.id } : {})
  const parent = (parentId && refs.get(parentId)) || null
  return {
    ...refOf(document, page?.icon ?? null),
    filename: documentDisplayName(document),
    scope: document.scope,
    projectId: document.projectId,
    folderId: document.folderId,
    markdown: writer.by === 'person' ? text : await maskedForAgent(organizationId, text),
    contentHash: working.contentHash,
    standing,
    draftVersionId: draft?.id ?? null,
    agentEdit,
    held: (draft && page?.held) || [],
    mayEdit: refusal === null,
    editRefusal: refusal,
    ...edited,
    parent,
    siblings: parent ? inOrder(siblingIds, refs) : [],
    children: inOrder(childIds, refs),
    links: inOrder(linked.links, refs),
    linksCut: linked.linksCut,
    linkedFrom: inOrder(linked.linkedFrom, refs),
  }
}

export async function lastEditShown({ organizationId, updatedAt }: Document, last: LastEdit | null): Promise<Pick<PageView, 'editedAt' | 'editedBy'>> {
  if (!last) return { editedAt: updatedAt.toISOString(), editedBy: null }
  const people = await resolvePeople(organizationId, [last.editedBy])
  return { editedAt: last.editedAt.toISOString(), editedBy: people.get(last.editedBy)?.name ?? null }
}

function requireOnShelf(parent: Document, shelf: DocumentShelf | null): void {
  const parentShelf = documentShelf(parent)
  if (shelf && parentShelf && shelfKey(parentShelf) === shelfKey(shelf)) return
  throw new BadRequestError('A page lies in a page of the same project, office library or person', { parentId: parent.id })
}

export async function arrangePage(session: AuthorizedSession, documentId: string, { parentId, icon }: ArrangePageRequest): Promise<ReadPage> {
  const document = await requirePageToWrite(session, documentId, await draftWriter())
  if (parentId) requireOnShelf(await requirePage(session, parentId), documentShelf(document))
  const arranged = await arrangePageIn({ documentId, organizationId: session.organizationId, editedBy: session.userId }, { parentDocumentId: parentId, icon })
  if (!arranged) throw new ConflictError('A page cannot lie in itself or in a page inside it', { reason: 'inside-itself' })
  publishShelfChanged(session.organizationId, documentShelf(document))
  return readWikiPage(session, documentId)
}

export async function createPage(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  input: Pick<CreatePageRequest, 'title' | 'folderId' | 'parentId' | 'markdown' | 'icon' | 'screeningRelease'>,
  request: Request,
): Promise<{ page: ReadPage; leftOut: readonly LeftOut[] }> {
  const writer = await draftWriter()
  const parent = input.parentId ? await requirePage(session, input.parentId) : null
  if (parent) requireOnShelf(parent, shelf)
  const { content, leftOut } = takeOverPage(input.markdown ?? '', input.title)
  const text = content.trim() ? await textToWrite(session, writer, '', wholePageText(content)) : null
  const documentId = await makePage(
    session,
    shelf,
    {
      filename: `${fitForPageTitle(input.title)}${PAGE_EXTENSION}`,
      text: EMPTY_PAGE_TEXT,
      folderId: input.folderId === undefined ? (parent?.folderId ?? null) : input.folderId,
      parentId: parent?.id ?? null,
      icon: input.icon ?? iconOfFetched(input.markdown ?? ''),
      nameReleased: input.screeningRelease === 'name',
      uploadKey: uploadKeyIn(request),
    },
    writer,
    request,
  )
  if (text !== null) await writePage(session, documentId, request, async () => text)
  return { page: await readWikiPage(session, documentId), leftOut }
}

const AGENTS_WORDS: DraftWriter = { by: 'outside-agent' }

const whoseWordsStay = ({ draft, published }: WorkingCopy, writer: DraftWriter): DraftWriter =>
  writer.by === 'person' && writtenBy(draft ?? published) === 'agent' ? AGENTS_WORDS : writer

/** Held text never becomes current, so a copy of the current text goes without it: it follows as a draft that is held again. */
export async function bringHeldText(session: AuthorizedSession, from: Document, toId: string, request?: Request): Promise<void> {
  if (!(await isWikiPage(from))) return
  const { working, text } = await readWorkingCopy(from, async (read) => ({
    working: read,
    text: read.draft && read.page?.held?.length ? await storedText(from.organizationId, read.fileId) : null,
  }))
  if (text === null) return
  const intoPage = async ({ draft }: WorkingCopy): Promise<string> => {
    if (draft) throw refusedAs(OPEN_DRAFT)
    return text
  }
  await writePage(session, toId, request, intoPage, whoseWordsStay(working, await draftWriter()))
}

export async function duplicatePage(session: AuthorizedSession, documentId: string, request: Request): Promise<ReadPage> {
  const writer = await draftWriter()
  const source = await requirePage(session, documentId)
  if (writer.by !== 'person') await refuseLicensedFileForAgent(session, documentId)
  const shelf = documentShelf(source)
  if (!shelf) throw new NotFoundError('This page lies on no shelf')
  const { working, text } = await readWorkingCopy(source, async (read) => ({ working: read, text: await storedText(session.organizationId, read.fileId) }))
  const parentId = working.page?.parentDocumentId ?? null
  const [t, held, parents] = await Promise.all([getTranslations(filesCopy), holdsOn(session.organizationId, text), refsFor(session, parentId ? [parentId] : [])])
  const isAgentsText = writtenBy(working.draft ?? working.published) === 'agent'
  const settled = held.length === 0 && !isAgentsText && (writer.by === 'person' || working.standing === 'settled')
  const copyId = await makePage(
    session,
    shelf,
    {
      filename: copyNameOf(source, true, t('copyRun.copyWord')),
      text: settled ? text : EMPTY_PAGE_TEXT,
      folderId: source.folderId,
      parentId: parentId && parents.has(parentId) ? parentId : null,
      icon: working.page?.icon ?? null,
      nameReleased: false,
    },
    writer,
    request,
  )
  if (settled) await replacePageLinks(copyId, session.organizationId, documentsLinkedIn(text))
  else await writePage(session, copyId, request, async () => text, whoseWordsStay(working, writer))
  return readWikiPage(session, copyId)
}

interface PageToMake {
  filename: string
  text: string
  folderId: string | null
  parentId: string | null
  icon: string | null
  nameReleased: boolean
  uploadKey?: string | null
}

async function makePage(
  session: AuthorizedSession,
  shelf: DocumentShelf,
  { filename, text, folderId, parentId, icon, nameReleased, uploadKey }: PageToMake,
  writer: DraftWriter,
  request: Request,
): Promise<string> {
  if (writer.by === 'agent') {
    draftBirthOf(writer)
    if (writer.origin) {
      await requireMayFileFrom(writer.origin, {
        organizationId: session.organizationId,
        projectId: shelf.kind === 'project' ? shelf.projectId : null,
        projectCollection: (await shelfCollectionName(shelf, session.organizationId)) ?? '',
        folderId,
      })
    }
  }

  const { filename: storedName, displayName } = storedUnder(filename)
  const file = new File([text], storedName, { type: PAGE_CONTENT_TYPE })
  const { documentId } = await uploadToShelf(session, shelf, { file, folderId, onConflict: 'keep_both', screeningRelease: nameReleased, uploadKey }, request)
  const document = await getAccessibleDocument(session, documentId, 'write')
  if (document.contentHash) await passScreening(documentId, session.organizationId, document.contentHash)
  await insertPage({ documentId, organizationId: session.organizationId, parentDocumentId: parentId, editedBy: session.userId, icon })
  if (displayName) await renameDocument(session, documentId, displayName, request, 'keep_both')
  return documentId
}

export async function savePage(session: AuthorizedSession, documentId: string, { markdown, ifMatch }: SavePageRequest, request?: Request): Promise<PageSaved> {
  return writePage(session, documentId, request, async (working) => {
    if (working.contentHash !== ifMatch) {
      const { markdown: newer, contentHash, standing } = await readWikiPage(session, documentId)
      throw new ConflictError('The page changed since you read it', { reason: PAGE_CHANGED, markdown: newer, contentHash, standing })
    }
    return storedPageText(markdown)
  })
}

export async function editPage(session: AuthorizedSession, documentId: string, asked: EditPageRequest, request?: Request): Promise<{ saved: PageSaved; leftOut: readonly LeftOut[] }> {
  const { organizationId } = session
  const { content: change, leftOut } = takeOverChange(asked)
  const saved = await writePage(session, documentId, request, async (working, writer) => {
    const text = await storedText(organizationId, working.fileId)
    const changed = writer.by === 'person' ? changedText(text, change) : await changedAsAgentSees(organizationId, text, change)
    if (!changed.ok) throw changeRefused(changed.refusal)
    return textToWrite(session, writer, text, changed.text)
  })
  return { saved, leftOut }
}

async function changedAsAgentSees(organizationId: string, text: string, change: EditPageRequest): Promise<ChangedText> {
  const seen = await maskedForAgent(organizationId, text)
  const expected = changedText(seen, change)
  if (!expected.ok || seen === text) return expected
  const changed = changedBehindMask(text, change)
  if (!changed.ok) return changed
  const [after, expectedAfter] = await Promise.all([changed.text, expected.text].map((each) => maskedForAgent(organizationId, each)))
  return after === expectedAfter ? changed : { ok: false, refusal: { reason: 'masked', field: change.edits ? 'edits' : 'insert' } }
}

async function textToWrite(session: AuthorizedSession, writer: DraftWriter, before: string, after: string): Promise<string> {
  if (writer.by === 'person') return after
  const checked = await withCheckedCitations(session, before, after)
  if (!checked.ok) throw changeRefused(checked.refusal)
  return checked.text
}

async function writePage(
  session: AuthorizedSession,
  documentId: string,
  request: Request | undefined,
  next: (working: WorkingCopy, writer: DraftWriter) => Promise<string>,
  wordsOf?: DraftWriter,
): Promise<PageSaved> {
  const writer = wordsOf ?? (await draftWriter())
  const document = await requirePageToWrite(session, documentId, writer)
  const find = async (): Promise<WorkingCopy> => workingCopyOf(await withPublishedVersion(session, document))
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const written = await readNewestFile(find, async (working) => {
      const refusal = standingRefusal(working, writer)
      if (refusal) throw refusedAs(refusal)
      const text = await next(working, writer)
      return (await readyFor(session, working, writer)) ? writeDraft(session, working, text, writer, request) : null
    })
    if (written) return written
  }
  throw keptChanging()
}

async function withPublishedVersion(session: AuthorizedSession, document: Document): Promise<Document> {
  if (document.publishedVersionId) return document
  const working = await workingCopyOf(document)
  if (working.published || working.draft) return document
  await createDocumentVersion(session, {
    document,
    op: 'upload',
    fileId: fileOf(document),
    contentType: document.contentType,
    fileSize: document.fileSize,
    contentHash: document.contentHash,
  })
  return getAccessibleDocument(session, document.id, 'write')
}

async function readyFor(session: AuthorizedSession, working: WorkingCopy, writer: DraftWriter): Promise<boolean> {
  const { standing, draft } = working
  if (!draft || standing === 'settled') return true
  if (writer.by === 'person') {
    if (standing !== 'agent_edit') return true
    const kept = await settleDraft(working.document, draft, session)
    return !kept.settled && kept.held.length > 0
  }
  if (standing === 'agent_edit') return true
  const settled = await settleDraft(working.document, draft, { userId: working.page?.editedBy ?? draft.createdBy, email: null })
  if (!settled.settled && settled.held.length > 0) throw refusedAs(HELD_BACK)
  return false
}

async function writeDraft(
  session: AuthorizedSession,
  working: WorkingCopy,
  text: string,
  writer: DraftWriter,
  request: Request | undefined,
): Promise<PageSaved | null> {
  const { organizationId, userId } = session
  const { document, draft, standing } = working
  const byAgent = writer.by !== 'person'
  const conversationId = draftBirthOf(writer).conversationId ?? null
  const follow = await followFrom(working)

  const stored = await storeFile(organizationId, document, { body: Buffer.from(text, 'utf8'), contentType: PAGE_CONTENT_TYPE }, { releasedBytes: draft?.fileSize ?? 0 })
  if (stored.contentHash === working.contentHash) {
    await forgetFile(organizationId, stored.fileId)
    return { id: document.id, contentHash: working.contentHash, standing, held: working.page?.held ?? [], draftVersionId: draft?.id ?? null, ...(await lastEditShown(document, working.page)) }
  }

  const held = await holdsOn(organizationId, text)
  const settles = standing !== 'draft'
  const edit = await recordPageEdit({
    documentId: document.id,
    organizationId,
    editedBy: userId,
    settlesAt: settles && held.length === 0 ? settlesAfter(new Date()) : null,
    held: settles && held.length > 0 ? held : null,
  })

  const bytes = { fileId: stored.fileId, fileSize: stored.fileSize, contentHash: stored.contentHash, contentType: PAGE_CONTENT_TYPE, screenedHash: null }
  const replacesHeldEdit = draft !== null && !byAgent && standing === 'agent_edit'
  let version: DocumentVersion | null = null
  try {
    if (draft && !replacesHeldEdit) version = await rewrittenDraft(working, draft, bytes)
    else if (!draft || (await discardedDraft(session, draft, request)))
      version = await startedDraft(session, working, bytes, { createdBy: userId, createdByActor: byAgent ? 'agent' : 'human', createdInConversationId: conversationId }, request)
  } catch (error) {
    await forgetFile(organizationId, stored.fileId)
    throw error
  }
  if (!version) {
    await forgetFile(organizationId, stored.fileId)
    return null
  }

  await textChanged(document, text, follow)
  announceContent(session, document.id, version.contentHash ?? '', byAgent)
  return {
    id: document.id,
    contentHash: version.contentHash ?? '',
    standing: byAgent ? 'agent_edit' : standing === 'draft' ? 'draft' : 'typing',
    held,
    draftVersionId: version.id,
    ...(await lastEditShown(document, edit)),
  }
}

export const followFrom = ({ document: { id, organizationId }, fileId }: WorkingCopy): Promise<FollowPassages> =>
  followPassages({ organizationId, documentId: id, before: () => storedText(organizationId, fileId) })

export async function textChanged({ id, organizationId }: Document, text: string, follow: FollowPassages): Promise<void> {
  await replacePageLinks(id, organizationId, documentsLinkedIn(text))
  await follow(text)
}

export function announceContent(session: AuthorizedSession, documentId: string, contentHash: string, byAgent: boolean): void {
  bestEffortInBackground(`telling the readers of page ${documentId}`, () =>
    publishToDocumentRoom(documentId, {
      kind: 'content.changed',
      contentHash,
      actor: {
        peerId: null,
        userId: session.userId,
        name: byAgent ? PRODUCT_NAME : (session.name ?? session.email),
        kind: byAgent ? AGENT_KIND : 'person',
      },
    }),
  )
}
