/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation } from '@/lib/db/schema/conversations'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { DocumentListRow } from '@/lib/documents/repository'

const requireResourceAccessMock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/sharing/access', () => ({
  requireResourceAccess: requireResourceAccessMock,
}))

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))

vi.mock('@/lib/conversations/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/conversations/repository')>()),
  findConversationInOrg: vi.fn(),
}))

vi.mock('@/lib/conversations/draft-preview', () => ({
  readConversationDraft: vi.fn(),
  readDraftFacts: vi.fn(),
}))

vi.mock('@/lib/conversations/draft-backend', () => ({
  recordDraftFilingInBackend: vi.fn(async () => undefined),
  listDraftPathsInBackend: vi.fn(async () => []),
}))

vi.mock('@/lib/documents/agent-file-revision', () => ({
  reviseWithAgentWork: vi.fn(),
}))

vi.mock('@/lib/documents/agent-folder', () => ({
  agentDestination: vi.fn(async (_session: unknown, _projectId: string, named: { sourceDocumentId?: string }) =>
    named.sourceDocumentId === undefined ? undefined : 'folder-source',
  ),
}))

vi.mock('@/lib/documents/access', () => ({
  getAccessibleDocument: vi.fn(async () => ({ id: 'doc-filed', folderId: 'folder-berichte' })),
}))

vi.mock('@/lib/documents/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/documents/repository')>()),
  findDocumentAuthoredByRef: vi.fn(),
  listProjectDocuments: vi.fn(),
}))

vi.mock('@/lib/documents/version-repository', () => ({
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
  findOpenVersion: vi.fn(),
  findPublishedVersion: vi.fn(),
  listDocumentVersions: vi.fn(async () => []),
}))

vi.mock('@/lib/documents/agent-document', () => ({
  fileAgentDocumentDraft: vi.fn(),
}))

vi.mock('@/lib/documents/agent-file', () => ({
  fileAgentFileDraft: vi.fn(),
}))

vi.mock('@/lib/conversations/draft-file', () => ({
  readConversationDraftBytes: vi.fn(),
}))

vi.mock('@/lib/documents/shelf-folders', () => ({
  findShelfFolder: vi.fn(async () => ({ id: 'folder-privat', name: 'Privat' })),
}))

vi.mock('@/lib/projects/folder-service', () => ({
  findProjectFolder: vi.fn(async (_projectId: string, folderId: string) => ({ id: folderId, name: 'Berichte' })),
  findRootProjectFolderByName: vi.fn(async () => ({ id: 'folder-berichte', name: 'Berichte' })),
}))

import { findRootProjectFolderByName } from '@/lib/projects/folder-service'
import { findConversationInOrg } from '@/lib/conversations/repository'
import {
  readConversationDraft,
  readDraftFacts,
  type ConversationDraftPreview,
  type DraftFacts,
  type DraftFiling,
} from '@/lib/conversations/draft-preview'
import { listDraftPathsInBackend, recordDraftFilingInBackend } from '@/lib/conversations/draft-backend'
import { reviseWithAgentWork } from '@/lib/documents/agent-file-revision'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { findOpenVersion, listDocumentVersions } from '@/lib/documents/version-repository'
import { getAccessibleDocument } from '@/lib/documents/access'
import {
  fileConversationDraft,
  filingReference,
  normalizeDraftPath,
  readDraftWithFiling,
} from '@/lib/conversations/draft-filing'
import { fileAgentDocumentDraft } from '@/lib/documents/agent-document'
import { fileAgentFileDraft } from '@/lib/documents/agent-file'
import { readConversationDraftBytes } from '@/lib/conversations/draft-file'
import { draftFileType } from '@/lib/conversations/draft-media'
import {
  DOCUMENT_LIST_LIMIT,
  findDocumentAuthoredByRef,
  listProjectDocuments,
} from '@/lib/documents/repository'

const PROJECT = '33333333-3333-4333-8333-333333333333'
const DOC = '11111111-1111-4111-8111-111111111111'
const VERSION = '22222222-2222-4222-8222-222222222222'

const session = { userId: 'user_1', organizationId: 'org_1' } as never

const conversation = (overrides: Partial<Conversation> = {}): Conversation =>
  ({
    id: 'conv-1',
    organizationId: 'org_1',
    projectId: PROJECT,
    ...overrides,
  }) as Conversation

const filler = (count: number, start = 0): DocumentListRow[] =>
  Array.from(
    { length: count },
    (_, i) => ({ id: `doc-${start + i}`, filename: `f-${start + i}.md`, displayName: `Bericht ${start + i}` }) as DocumentListRow,
  )

const facts = (overrides: Partial<DraftFacts> = {}): DraftFacts => ({
  version: 2,
  filing: null,
  previousVersion: null,
  derivedFrom: null,
  ...overrides,
})

const preview = (overrides: Partial<ConversationDraftPreview> = {}): ConversationDraftPreview =>
  ({
    path: 'entwuerfe/aktenvermerk.md',
    encoding: 'utf-8',
    content: '# Aktenvermerk\n',
    version: 2,
    bytes: 16,
    mediaType: 'text/markdown',
    filedAtVersion: null,
    filing: null,
    ...overrides,
  }) as ConversationDraftPreview

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readDraftFacts).mockResolvedValue(facts())
  requireResourceAccessMock.mockResolvedValue({ role: 'viewer' })
  vi.mocked(findConversationInOrg).mockResolvedValue(conversation())
  vi.mocked(readConversationDraft).mockResolvedValue(preview())
  vi.mocked(findDocumentAuthoredByRef).mockResolvedValue(null)
  vi.mocked(listProjectDocuments).mockResolvedValue([])
  vi.mocked(fileAgentDocumentDraft).mockResolvedValue({
    documentId: DOC,
    version: { id: VERSION, state: 'draft', contentHash: 'sha256:filed', versionNumber: 1 } as DocumentVersion,
    alreadyFiled: false,
    folderId: null,
  })
})

describe('fileConversationDraft — one normalized path for read, title and ref', () => {
  it('reads, titles and refs the same normalized path, whatever fringe the card carried', async () => {
    const filed = await fileConversationDraft(session, 'conv-1', {
      path: ' /entwuerfe/Aktenvermerk.md',
      title: 'Aktenvermerk',
    })

    expect(filed.documentId).toBe(DOC)
    expect(readConversationDraft).toHaveBeenCalledWith(session, 'conv-1', 'entwuerfe/Aktenvermerk.md')
    expect(vi.mocked(fileAgentDocumentDraft).mock.calls[0][0]).toMatchObject({
      ref: filingReference('conv-1', '/entwuerfe/Aktenvermerk.md'),
    })
  })

  it('falls back to the normalized file name when the card carried no title', async () => {
    await fileConversationDraft(session, 'conv-1', { path: '/entwuerfe/Notiz.md' })

    expect(vi.mocked(fileAgentDocumentDraft).mock.calls[0][0]).toMatchObject({
      title: 'Notiz.md',
      ref: filingReference('conv-1', '/entwuerfe/Notiz.md'),
    })
  })

  it('normalizes the same way twice — fringe never mints a second reference', () => {
    expect(normalizeDraftPath(' /entwuerfe/Aktenvermerk.md')).toBe('entwuerfe/Aktenvermerk.md')
    expect(filingReference('conv-1', ' /entwuerfe/Aktenvermerk.md')).toBe(
      filingReference('conv-1', '/entwuerfe/Aktenvermerk.md'),
    )
  })
})

describe('fileConversationDraft — the same-name veto scans every page', () => {
  it('vetoes a clash sitting past the first page, carrying that row', async () => {
    const clash = {
      id: 'doc-9',
      filename: 'x.md',
      displayName: 'Der späte Zwilling',
      folderId: 'folder-berichte',
    } as DocumentListRow
    vi.mocked(listProjectDocuments)
      .mockResolvedValueOnce(filler(DOCUMENT_LIST_LIMIT))
      .mockResolvedValueOnce([clash])

    const failure = await fileConversationDraft(session, 'conv-1', {
      path: '/entwuerfe/zwilling.md',
      title: 'Der späte Zwilling',
    }).catch((error: unknown) => error)
    expect(failure).toMatchObject({
      status: 409,
      details: { reason: 'same-name', documentId: 'doc-9', displayName: 'Der späte Zwilling' },
    })

    expect(listProjectDocuments).toHaveBeenCalledTimes(2)
    expect(vi.mocked(listProjectDocuments).mock.calls[1][2]).toMatchObject({
      offset: DOCUMENT_LIST_LIMIT,
    })
    expect(fileAgentDocumentDraft).not.toHaveBeenCalled()
  })

  it('lets a document of that title in another folder stand: it is another document', async () => {
    vi.mocked(listProjectDocuments).mockResolvedValueOnce([
      { id: 'doc-elsewhere', filename: 'x.md', displayName: 'der späte zwilling', folderId: 'folder-protokolle' } as DocumentListRow,
    ])

    await fileConversationDraft(session, 'conv-1', { path: '/entwuerfe/zwilling.md', title: 'Der späte Zwilling' })

    expect(fileAgentDocumentDraft).toHaveBeenCalled()
  })

  it('vetoes nothing while the folder it files into does not exist yet', async () => {
    vi.mocked(findRootProjectFolderByName).mockResolvedValueOnce(null)

    await fileConversationDraft(session, 'conv-1', { path: '/entwuerfe/zwilling.md', title: 'Der späte Zwilling' })

    expect(listProjectDocuments).not.toHaveBeenCalled()
    expect(fileAgentDocumentDraft).toHaveBeenCalled()
  })

  it('files once the scan ends on a short page with no clash', async () => {
    vi.mocked(listProjectDocuments)
      .mockResolvedValueOnce(filler(DOCUMENT_LIST_LIMIT))
      .mockResolvedValueOnce(filler(3, DOCUMENT_LIST_LIMIT))

    const filed = await fileConversationDraft(session, 'conv-1', {
      path: '/entwuerfe/neu.md',
      title: 'Ganz neu',
    })

    expect(filed.documentId).toBe(DOC)
    expect(listProjectDocuments).toHaveBeenCalledTimes(2)
    expect(fileAgentDocumentDraft).toHaveBeenCalled()
  })
})

describe('fileConversationDraft — a file a script made', () => {
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

  beforeEach(() => {
    vi.mocked(readConversationDraftBytes).mockResolvedValue({
      path: 'drafts/flaechen.xlsx',
      filename: 'flaechen.xlsx',
      type: draftFileType('drafts/flaechen.xlsx'),
      bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
      etag: '"abc"',
    })
    vi.mocked(fileAgentFileDraft).mockResolvedValue({
      documentId: DOC,
      version: { id: VERSION, state: 'draft' } as DocumentVersion,
      alreadyFiled: false,
      folderId: 'folder-1',
    })
  })

  it('files the bytes as an agent file in the reader’s session, never as Markdown', async () => {
    const filed = await fileConversationDraft(session, 'conv-1', {
      path: '/drafts/flaechen.xlsx',
      title: 'Flächenaufstellung',
    })

    expect(filed).toMatchObject({ documentId: DOC, versionId: VERSION, folderName: 'Berichte' })
    expect(readConversationDraftBytes).toHaveBeenCalledWith(session, 'conv-1', 'drafts/flaechen.xlsx')
    expect(readConversationDraft).not.toHaveBeenCalled()
    expect(fileAgentDocumentDraft).not.toHaveBeenCalled()
    const call = vi.mocked(fileAgentFileDraft).mock.calls[0][0]
    expect(call).toMatchObject({
      contentType: XLSX,
      filename: 'flaechen.xlsx',
      title: 'Flächenaufstellung',
      originConversationId: 'conv-1',
      ref: filingReference('conv-1', '/drafts/flaechen.xlsx'),
    })
    expect(call).not.toHaveProperty('actingHuman', false)
  })

  it('files an SVG the store kept as text through the file path too', async () => {
    vi.mocked(readConversationDraftBytes).mockResolvedValue({
      path: 'drafts/schnitt.svg',
      filename: 'schnitt.svg',
      type: draftFileType('drafts/schnitt.svg'),
      bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      etag: '"svg"',
    })

    await fileConversationDraft(session, 'conv-1', { path: '/drafts/schnitt.svg' })

    expect(vi.mocked(fileAgentFileDraft).mock.calls[0][0]).toMatchObject({ contentType: 'image/svg+xml' })
  })

  it.each([
    ['tabelle.csv', 'csv', 'Excel workbook'],
    ['plan.jpg', 'image', 'PNG'],
    ['plan.jpeg', 'image', 'PNG'],
  ])('refuses %s before reading anything, and says what to make instead', async (name, format, instead) => {
    const failure = await fileConversationDraft(session, 'conv-1', { path: `/drafts/${name}` }).catch(
      (error: unknown) => error,
    )

    expect(failure).toMatchObject({
      status: 422,
      message: expect.stringContaining(instead),
      details: { reason: 'not-fileable', format },
    })
    expect(readConversationDraftBytes).not.toHaveBeenCalled()
    expect(fileAgentFileDraft).not.toHaveBeenCalled()
  })
})

describe('fileConversationDraft — one filing truth for the card and the agent', () => {
  const XLSX_PATH = '/drafts/Flaechen.xlsx'
  const filedAt = (version: number) => ({
    documentId: 'doc-filed',
    versionId: 'ver-filed',
    contentHash: 'sha256:filed',
    state: 'draft',
    filedAtVersion: version,
    kind: '' as const,
  })

  beforeEach(() => {
    vi.mocked(readConversationDraftBytes).mockResolvedValue({
      path: 'drafts/Flaechen.xlsx',
      filename: 'Flaechen.xlsx',
      type: draftFileType('drafts/Flaechen.xlsx'),
      bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
      etag: '"abc"',
    })
    vi.mocked(fileAgentFileDraft).mockResolvedValue({
      documentId: DOC,
      version: { id: VERSION, state: 'draft', contentHash: 'sha256:new', versionNumber: 1 } as DocumentVersion,
      alreadyFiled: false,
      folderId: null,
    })
    vi.mocked(reviseWithAgentWork).mockResolvedValue({
      document: { id: 'doc-filed', folderId: 'folder-berichte', displayName: 'Raumbuch.xlsx', filename: 'Raumbuch.xlsx' } as never,
      version: { id: 'ver-2', state: 'draft', contentHash: 'sha256:v2', versionNumber: 2 } as DocumentVersion,
      forked: false,
      unchanged: false,
    })
  })

  it('writes a filing made with the button back to the conversation, with the draft version it filed', async () => {
    await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH, name: 'Flächen' })

    expect(recordDraftFilingInBackend).toHaveBeenCalledWith('conv-1', '/drafts/Flaechen.xlsx', {
      documentId: DOC,
      versionId: VERSION,
      contentHash: 'sha256:new',
      state: 'draft',
      draftVersion: 2,
      kind: '',
    })
  })

  it('updates the filed document with the new bytes when the draft changed since filing, never a silent no-op', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ version: 2, filing: filedAt(1) }))

    const filed = await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH })

    expect(filed).toMatchObject({ outcome: 'updated', versionId: 'ver-2', documentId: 'doc-filed' })
    expect(vi.mocked(reviseWithAgentWork).mock.calls[0][1]).toMatchObject({
      documentId: 'doc-filed',
      ifMatch: 'sha256:filed',
      agentFiledOnly: true,
      work: { kind: 'file' },
    })
    expect(fileAgentFileDraft).not.toHaveBeenCalled()
    expect(listProjectDocuments).not.toHaveBeenCalled()
    expect(vi.mocked(recordDraftFilingInBackend).mock.calls[0][2]).toMatchObject({ versionId: 'ver-2', draftVersion: 2 })
  })

  it('answers the filed document unchanged when the draft did not change', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ version: 2, filing: filedAt(2) }))
    vi.mocked(findOpenVersion).mockResolvedValue({ id: 'ver-filed', state: 'draft', versionNumber: 1 } as DocumentVersion)

    const filed = await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH })

    expect(filed).toMatchObject({ outcome: 'unchanged', versionId: 'ver-filed', folderId: 'folder-berichte' })
    expect(reviseWithAgentWork).not.toHaveBeenCalled()
  })

  it('finds a binary filed before the filing was written back, by the version this conversation wrote', async () => {
    vi.mocked(findDocumentAuthoredByRef).mockResolvedValue({ id: 'doc-filed', filename: 'x', folderId: null })
    vi.mocked(listDocumentVersions).mockResolvedValue([
      { id: 'ver-1', state: 'published', contentHash: 'sha256:agent', originConversationId: 'conv-1' },
      { id: 'ver-2', state: 'draft', contentHash: 'sha256:person', originConversationId: null },
    ] as DocumentVersion[])

    await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH })

    expect(vi.mocked(findDocumentAuthoredByRef).mock.calls[0][3]).toBe('agent_file')
    expect(vi.mocked(reviseWithAgentWork).mock.calls[0][1]).toMatchObject({
      documentId: 'doc-filed',
      ifMatch: 'sha256:agent',
      ownVersionId: 'ver-1',
    })
  })

  describe('beside another draft of the chat with the same file name', () => {
    const NAMED_ALIKE = ['/drafts/haus-a/raumbuch.xlsx', '/drafts/haus-b/raumbuch.xlsx']
    const authoredBy = (documents: Record<string, string>) =>
      vi.mocked(findDocumentAuthoredByRef).mockImplementation(async (ref) =>
        documents[ref] ? { id: documents[ref], filename: 'raumbuch.xlsx', folderId: null } : null,
      )

    beforeEach(() => {
      vi.mocked(listDocumentVersions).mockResolvedValue([
        { id: 'ver-1', state: 'draft', contentHash: 'sha256:agent', originConversationId: 'conv-1' },
      ] as DocumentVersion[])
    })

    it('files the second as a document of its own, never as a version of the first', async () => {
      await fileConversationDraft(session, 'conv-1', { path: NAMED_ALIKE[0] })
      authoredBy({ [vi.mocked(fileAgentFileDraft).mock.calls[0][0].ref]: 'doc-haus-a' })

      const second = await fileConversationDraft(session, 'conv-1', { path: NAMED_ALIKE[1], name: 'Raumbuch Haus B' })

      expect(second.outcome).toBe('filed')
      expect(vi.mocked(fileAgentFileDraft).mock.calls[1][0]).toMatchObject({ filename: 'Raumbuch Haus B.xlsx' })
      expect(reviseWithAgentWork).not.toHaveBeenCalled()
    })

    it('takes a document filed when the file name alone was the reference only while the name tells them apart', async () => {
      authoredBy({ 'conv-1-raumbuch-xlsx': 'doc-filed' })

      vi.mocked(listDraftPathsInBackend).mockResolvedValue([NAMED_ALIKE[0], '/drafts/plan.pdf'])
      expect((await fileConversationDraft(session, 'conv-1', { path: NAMED_ALIKE[0] })).outcome).toBe('updated')

      vi.mocked(listDraftPathsInBackend).mockResolvedValue(NAMED_ALIKE)
      expect((await fileConversationDraft(session, 'conv-1', { path: NAMED_ALIKE[1] })).outcome).toBe('filed')
      expect(reviseWithAgentWork).toHaveBeenCalledTimes(1)
    })
  })

  it('files afresh when a person deleted the filed document', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ version: 2, filing: filedAt(1) }))
    vi.mocked(reviseWithAgentWork).mockRejectedValueOnce(new NotFoundError())

    const filed = await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH })

    expect(filed).toMatchObject({ outcome: 'filed', documentId: DOC })
    expect(fileAgentFileDraft).toHaveBeenCalled()
  })

  it('keeps a filed new Fassung on the revision path when the draft is filed again', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ version: 3, filing: { ...filedAt(2), kind: 'revision' } }))

    const filed = await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH })

    expect(filed.outcome).toBe('revised')
    expect(vi.mocked(reviseWithAgentWork).mock.calls[0][1]).toMatchObject({
      documentId: 'doc-filed',
      ownVersionId: 'ver-filed',
      agentFiledOnly: false,
    })
    expect(vi.mocked(recordDraftFilingInBackend).mock.calls[0][2]).toMatchObject({ kind: 'revision' })
  })

  it('says in its refusal that a person changed the filed document, and writes over it only when asked', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ version: 3, filing: filedAt(1) }))
    vi.mocked(reviseWithAgentWork).mockRejectedValueOnce(
      new ConflictError('changed', { reason: 'changed-in-project', versionNumber: 2 }),
    )

    const failure = await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH }).catch((error: unknown) => error)
    expect(failure).toMatchObject({ status: 409, details: { reason: 'changed-in-project' } })

    await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH, overChanges: true })
    expect(vi.mocked(reviseWithAgentWork).mock.calls[1][1]).toMatchObject({ overChanges: true })
  })

  it('files a filed draft as its own file under a reference of its own when the person chooses that', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ version: 2, filing: filedAt(1) }))

    await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH, as: 'own', name: 'Flächen neu' })

    await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH, as: 'own', name: 'Flächen neu' })

    const ref = vi.mocked(fileAgentFileDraft).mock.calls[0][0].ref
    expect(ref).not.toBe(filingReference('conv-1', XLSX_PATH))
    expect(ref.startsWith(filingReference('conv-1', XLSX_PATH))).toBe(true)
    expect(vi.mocked(fileAgentFileDraft).mock.calls[1][0].ref).toBe(ref)
    expect(reviseWithAgentWork).not.toHaveBeenCalled()
  })

  it('files the dialog’s name as the file name, umlauts and spaces kept', async () => {
    await fileConversationDraft(session, 'conv-1', { path: XLSX_PATH, name: 'Flächenaufstellung Haus B' })

    expect(vi.mocked(fileAgentFileDraft).mock.calls[0][0]).toMatchObject({
      filename: 'Flächenaufstellung Haus B.xlsx',
      title: 'Flächenaufstellung Haus B.xlsx',
    })
  })
})

describe('fileConversationDraft — a draft made from a project document', () => {
  const SOURCE = { documentId: 'doc-raumbuch', name: 'Raumbuch.xlsx', contentHash: 'sha256:read' }

  beforeEach(() => {
    vi.mocked(readConversationDraftBytes).mockResolvedValue({
      path: 'drafts/Raumbuch.xlsx',
      filename: 'Raumbuch.xlsx',
      type: draftFileType('drafts/Raumbuch.xlsx'),
      bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
      etag: '"abc"',
    })
    vi.mocked(fileAgentFileDraft).mockResolvedValue({
      documentId: DOC,
      version: { id: VERSION, state: 'draft', contentHash: 'sha256:new', versionNumber: 1 } as DocumentVersion,
      alreadyFiled: false,
      folderId: 'folder-source',
    })
    vi.mocked(reviseWithAgentWork).mockResolvedValue({
      document: { id: 'doc-raumbuch', folderId: 'folder-source', displayName: 'Raumbuch.xlsx', filename: 'Raumbuch.xlsx' } as never,
      version: { id: 'ver-4', state: 'draft', contentHash: 'sha256:v4', versionNumber: 4 } as DocumentVersion,
      forked: true,
      unchanged: false,
    })
  })

  it('files as a separate file in the source’s folder unless the person chose a new Fassung', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ derivedFrom: SOURCE }))

    await fileConversationDraft(session, 'conv-1', { path: '/drafts/Raumbuch.xlsx' })

    expect(vi.mocked(fileAgentFileDraft).mock.calls[0][0]).toMatchObject({ folderId: 'folder-source' })
    expect(reviseWithAgentWork).not.toHaveBeenCalled()
  })

  it('files the next Fassung of the source, with the Änderungsvermerk, when the person chose it', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ derivedFrom: SOURCE }))

    const filed = await fileConversationDraft(session, 'conv-1', {
      path: '/drafts/Raumbuch.xlsx',
      as: 'revision',
      changeNote: 'Fläche Raum 2.04 korrigiert',
    })

    expect(filed).toMatchObject({ outcome: 'revised', versionNumber: 4, revisionOf: { documentId: 'doc-raumbuch' } })
    expect(vi.mocked(reviseWithAgentWork).mock.calls[0][1]).toMatchObject({
      documentId: 'doc-raumbuch',
      projectId: PROJECT,
      ifMatch: 'sha256:read',
      changeNote: 'Fläche Raum 2.04 korrigiert',
      agentFiledOnly: false,
    })
    expect(fileAgentFileDraft).not.toHaveBeenCalled()
  })

  it('refuses a Markdown draft as a new Fassung of a project document', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ derivedFrom: SOURCE }))
    const failure = await fileConversationDraft(session, 'conv-1', { path: '/drafts/vermerk.md', as: 'revision' }).catch(
      (error: unknown) => error,
    )
    expect(failure).toMatchObject({ status: 422, details: { reason: 'not-fileable' } })
    expect(reviseWithAgentWork).not.toHaveBeenCalled()
  })

  it('tells the agent to read the source again when its draft records no source version, instead of asking for an ifMatch it cannot send', async () => {
    vi.mocked(readDraftFacts).mockResolvedValue(facts({ derivedFrom: { ...SOURCE, contentHash: null } }))
    const failure = await fileConversationDraft(session, 'conv-1', {
      path: '/drafts/Raumbuch.xlsx',
      as: 'revision',
      actingHuman: false,
    }).catch((error: unknown) => error)
    expect(failure).toMatchObject({
      status: 422,
      details: { reason: 'source-version-unknown', next: 'reread-source', documentId: 'doc-raumbuch' },
    })
    expect(String((failure as Error).message)).toContain('Read Raumbuch.xlsx again')
    expect(reviseWithAgentWork).not.toHaveBeenCalled()
  })

  it('refuses a new Fassung for a draft that came from no document', async () => {
    const failure = await fileConversationDraft(session, 'conv-1', { path: '/drafts/Raumbuch.xlsx', as: 'revision' }).catch(
      (error: unknown) => error,
    )
    expect(failure).toMatchObject({ status: 400, details: { reason: 'no-source-document' } })
  })
})

describe('readDraftWithFiling — reading a draft says where it is filed and files nothing', () => {
  const PATH = '/entwuerfe/aktenvermerk.md'
  const recorded = (overrides: Partial<DraftFiling> = {}): DraftFiling => ({
    documentId: 'doc-filed',
    versionId: 'ver-filed',
    contentHash: 'sha256:filed',
    state: 'draft',
    filedAtVersion: 1,
    kind: '',
    ...overrides,
  })

  beforeEach(() => {
    vi.mocked(getAccessibleDocument).mockResolvedValue({ id: 'doc-filed', folderId: 'folder-berichte' } as never)
    vi.mocked(findOpenVersion).mockResolvedValue({ id: 'ver-now', state: 'draft', versionNumber: 4 } as DocumentVersion)
  })

  afterEach(() => {
    expect(fileAgentDocumentDraft).not.toHaveBeenCalled()
    expect(fileAgentFileDraft).not.toHaveBeenCalled()
    expect(reviseWithAgentWork).not.toHaveBeenCalled()
    expect(recordDraftFilingInBackend).not.toHaveBeenCalled()
  })

  it('names the document, its folder and the draft version in it, though the draft was written on since', async () => {
    vi.mocked(readConversationDraft).mockResolvedValue(preview({ version: 3, filing: recorded() }))

    const draft = await readDraftWithFiling(session, 'conv-1', PATH)

    expect(draft).toMatchObject({ content: '# Aktenvermerk\n', version: 3 })
    expect(draft.filing).toEqual({
      documentId: 'doc-filed',
      versionId: 'ver-now',
      state: 'draft',
      alreadyFiled: true,
      folderId: 'folder-berichte',
      folderName: 'Berichte',
      outcome: 'unchanged',
      versionNumber: 4,
      draftVersion: 1,
      revisionOf: null,
    })
  })

  it('says a draft is filed nowhere once its document is gone or closed to the reader', async () => {
    vi.mocked(readConversationDraft).mockResolvedValue(preview({ filing: recorded() }))
    vi.mocked(getAccessibleDocument).mockRejectedValue(new NotFoundError())

    expect(await readDraftWithFiling(session, 'conv-1', PATH)).toMatchObject({ content: '# Aktenvermerk\n', filing: null })
  })

  it('says a draft that was never filed is filed nowhere', async () => {
    expect((await readDraftWithFiling(session, 'conv-1', PATH)).filing).toBeNull()
  })

  it('finds a filing from before filings were written back, and claims no draft version for it', async () => {
    vi.mocked(findDocumentAuthoredByRef).mockResolvedValue({ id: 'doc-filed', filename: 'x', folderId: null })
    vi.mocked(listDocumentVersions).mockResolvedValue([
      { id: 'ver-1', state: 'published', contentHash: 'sha256:agent', originConversationId: 'conv-1' },
    ] as DocumentVersion[])

    const { filing } = await readDraftWithFiling(session, 'conv-1', PATH)

    expect(vi.mocked(findDocumentAuthoredByRef).mock.calls[0][0]).toBe(filingReference('conv-1', PATH))
    expect(filing).toMatchObject({ documentId: 'doc-filed', folderName: 'Berichte' })
    expect(filing).not.toHaveProperty('draftVersion')
  })

  it('names the folder of the person’s own shelf for a chat without a project', async () => {
    vi.mocked(findConversationInOrg).mockResolvedValue(conversation({ projectId: null }))
    vi.mocked(readConversationDraft).mockResolvedValue(preview({ filing: recorded({ filedAtVersion: 2 }) }))

    const { filing } = await readDraftWithFiling(session, 'conv-1', PATH)

    expect(filing).toMatchObject({ documentId: 'doc-filed', folderName: 'Privat', draftVersion: 2 })
    expect(findDocumentAuthoredByRef).not.toHaveBeenCalled()
  })
})
