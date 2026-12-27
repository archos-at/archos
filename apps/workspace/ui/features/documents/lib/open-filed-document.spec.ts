// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { resetFilePeekBinding } from './open-file-peek'
import { openFiledDocument } from './open-filed-document'

const ROW = {
  id: 'doc-9',
  filename: 'Tiefenrecherche_Brandschutz.pdf',
  displayName: null,
  status: 'stored',
  contentType: 'application/pdf',
  fileSize: 1048576,
  createdAt: '2026-01-01T00:00:00.000Z',
  authoredBy: 'agent',
}

function answerWith(body: unknown, ok = true): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response)),
  )
}

beforeEach(() => {
  resetFilePeekBinding()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false, context: {} })
  useChatStore.setState({ composerSubject: null })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('opening the artifact the agent just filed', () => {
  it('does not bind it as the composer subject', async () => {
    answerWith(ROW)
    await openFiledDocument({ documentId: 'doc-9', projectId: 'proj-1' })
    expect(useChatStore.getState().composerSubject).toBeNull()
  })
})

describe('when the row cannot be read', () => {
  it('says so instead of opening an empty pane', async () => {
    answerWith(null, false)
    await expect(openFiledDocument({ documentId: 'doc-9', projectId: 'proj-1' })).resolves.toBe(false)
    expect(useFilePreviewStore.getState().file).toBeNull()
  })

  it('refuses a body that is not a document', async () => {
    answerWith({ error: 'nope' })
    await expect(openFiledDocument({ documentId: 'doc-9', projectId: 'proj-1' })).resolves.toBe(false)
    expect(useFilePreviewStore.getState().file).toBeNull()
  })
})

describe('a plan opened again from its status', () => {
  const FACTS = { title: 'Grundriss Erdgeschoss', scale: '1:100', revision: 'C', documentNumber: 'EG-01' }
  const LINKS = {
    supersededBy: { id: 'doc-10', filename: 'EG_Index_D.pdf' },
    supersedes: [{ id: 'doc-8', filename: 'EG_Index_B.pdf' }],
    suggestion: null,
    changeSummary: null,
  }

  it('carries the sheet, scale, Index and the newer plan the first open showed', async () => {
    answerWith({ ...ROW, revisionFacts: FACTS, revision: LINKS, versionCount: 3, topics: ['Brandschutz'] })
    await expect(openFiledDocument({ documentId: 'doc-9', projectId: 'proj-1' })).resolves.toBe(true)

    expect(useFilePreviewStore.getState().file).toMatchObject({
      id: 'doc-9',
      revisionFacts: FACTS,
      revision: LINKS,
      versionCount: 3,
      topics: ['Brandschutz'],
    })
  })

  it('opens without them when the status has none, or a newer plan it cannot name', async () => {
    answerWith({ ...ROW, revision: { supersededBy: { id: 'doc-10' }, supersedes: [] } })
    await openFiledDocument({ documentId: 'doc-9', projectId: 'proj-1' })

    expect(useFilePreviewStore.getState().file).toMatchObject({ revisionFacts: null, revision: { supersededBy: null, supersedes: [] } })
  })
})

describe('a document the content check holds, or one still being read', () => {
  it('opens with the stored reason, not as one whose reason is unknown', async () => {
    const quarantine = { reasons: [{ kind: 'iban', count: 1, pages: [2] }], checked: 'full' }
    answerWith({ ...ROW, status: 'quarantined', quarantine })
    await openFiledDocument({ documentId: 'doc-9', projectId: 'proj-1' })
    expect(useFilePreviewStore.getState().file).toMatchObject({ status: 'quarantined', quarantine })
  })

  it('says that it can be found already', async () => {
    const inFlight = { stage: 'reading', findable: true }
    answerWith({ ...ROW, status: 'processing', inFlight })
    await openFiledDocument({ documentId: 'doc-9', projectId: 'proj-1' })
    expect(useFilePreviewStore.getState().file).toMatchObject({ inFlight })
  })
})
