import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { DocumentDraftCard } from './DocumentDraftCard'
import { filingBody, filingCalls, fileThroughDialog, openSaveDialog, stubFetch } from './draft-filing.fixtures'
import { PRODUCT_NAME } from '@/lib/brand'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import type { FileItem } from '@/features/documents/file-types'

const setCardDecision = vi.fn()

let stubbedProjectId: string | null = 'proj-1'
let stubbedCardInteractions: Record<string, { decision: string; decidedAt: string }> | undefined
let stubbedLaterMessages: Array<{ id: string; cards: unknown[] }> = []

const storeState = () => ({
  projectId: stubbedProjectId,
  setCardDecision,
  currentConversation: {
    id: 'conv-1',
    messages: [{ id: 'msg-1', cardInteractions: stubbedCardInteractions }, ...stubbedLaterMessages],
  },
  conversations: [],
})

vi.mock('@/features/chat/store', () => {
  const useChatStore = (selector: (s: unknown) => unknown) => selector(storeState())
  useChatStore.getState = () => storeState()
  return { useChatStore }
})

const openFiledDocument = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('@/features/documents/lib/open-filed-document', () => ({ openFiledDocument }))

const DRAFT = {
  title: 'Aktenvermerk – Abweichung Fluchtweglänge',
  path: '/entwuerfe/aktenvermerk-fluchtweg.md',
  bytes: 4820,
  version: 3,
  cardKey: 'document_draft-0',
  messageId: 'msg-1',
}

const FILED = {
  ...DRAFT,
  documentId: 'doc-1',
  versionId: 'ver-1',
  versionState: 'published' as const,
}

describe('DocumentDraftCard — the draft, before it is filed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => ({}) })))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('does not claim the draft is in the project', () => {
    render(<DocumentDraftCard {...DRAFT} />)

    expect(screen.queryByText('Filed in the project as a draft')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open in the project' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit for approval' })).not.toBeInTheDocument()
  })

  it('files the draft into the project on one press, and remembers that it did', async () => {
    stubFetch(() =>
        Promise.resolve({
          ok: true,
          status: 201,
          json: async () => ({ documentId: 'doc-1', versionId: 'ver-1', state: 'draft', alreadyFiled: false }),
        }),
      )
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    await fileThroughDialog(user)

    expect(fetch).toHaveBeenCalledWith(
      '/api/conversations/conv-1/draft/file',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(filingBody()).toEqual({
      path: DRAFT.path,
      title: DRAFT.title,
      force: false,
      folderId: null,
      name: `${DRAFT.title}.md`,
    })
    expect(await screen.findByRole('link', { name: 'Open in the project' })).toHaveAttribute(
      'href',
      expect.stringContaining('doc-1'),
    )
    await waitFor(() => expect(setCardDecision).toHaveBeenCalledWith('msg-1', 'document_draft-0', 'filed'))
  })

  it('says it is filing while the request is in flight', async () => {
    let resolveFile!: (response: Response) => void
    stubFetch(() => new Promise<Response>((resolve) => { resolveFile = resolve }))
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    const fileButton = screen.getByRole('button', { name: 'File into the project' })
    fileButton.focus()
    await user.keyboard('{Enter}')
    await screen.findByTestId('save-to-project')
    await waitFor(() => expect(screen.getByTestId('save-to-project-submit')).not.toHaveAttribute('aria-disabled'))
    await user.keyboard('{Enter}')

    const busy = screen.getByTestId('save-to-project-submit')
    await waitFor(() => expect(busy).toHaveAttribute('aria-busy', 'true'))
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    await user.click(busy)
    await user.keyboard('{Enter}')
    expect(filingCalls()).toHaveLength(1)
    resolveFile({
      ok: true,
      status: 201,
      json: async () => ({ documentId: 'doc-1', versionId: 'ver-1', state: 'draft', alreadyFiled: false }),
    } as Response)
    expect(await screen.findByRole('link', { name: 'Open in the project' })).toBeInTheDocument()
  })

  it('parks a same-name collision for an explicit confirmation, never a silent copy', async () => {
    stubFetch(() =>
        Promise.resolve({
          ok: false,
          status: 409,
          json: async () => ({
            error: 'A document with this title is already in the project.',
            code: 'CONFLICT',
            details: { reason: 'same-name', documentId: 'doc-9', displayName: 'Bestehender Bericht' },
          }),
        }),
      )
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    await fileThroughDialog(user)

    expect(await screen.findByTestId('document-draft-conflict')).toBeInTheDocument()
    expect(screen.getByText('A document with this name is already in the project.')).toBeInTheDocument()
    expect(screen.getByTestId('document-draft-conflict-open')).toHaveTextContent('Bestehender Bericht')
    expect(setCardDecision).not.toHaveBeenCalled()

    stubFetch(() =>
        Promise.resolve({
          ok: true,
          status: 201,
          json: async () => ({ documentId: 'doc-2', versionId: 'ver-2', state: 'draft', alreadyFiled: false }),
        }),
      )
    await user.click(screen.getByRole('button', { name: 'File anyway' }))

    expect(filingBody()).toMatchObject({ force: true, folderId: null, name: `${DRAFT.title}.md` })
    expect(await screen.findByRole('link', { name: 'Open in the project' })).toHaveAttribute(
      'href',
      expect.stringContaining('doc-2'),
    )
    await waitFor(() => expect(setCardDecision).toHaveBeenCalledWith('msg-1', 'document_draft-0', 'filed'))
  })

  it('names the Files pane when the reference filed and moved on', async () => {
    stubFetch(() =>
        Promise.resolve({
          ok: false,
          status: 409,
          json: async () => ({
            error: 'This draft has already been filed and is no longer a draft',
            code: 'CONFLICT',
            details: { reason: 'already-submitted' },
          }),
        }),
      )
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    await fileThroughDialog(user)

    await waitFor(() => expect(screen.getByTestId('save-to-project-error')).toBeInTheDocument())
    expect(screen.getByText('This draft has already been filed. Continue in Files.')).toBeInTheDocument()
    expect(screen.queryByTestId('document-draft-conflict')).not.toBeInTheDocument()
    expect(setCardDecision).not.toHaveBeenCalled()
  })

  it('says why a thread that drew on a restricted folder cannot file here (ADR-0087)', async () => {
    const refusal =
      'This conversation draws on a folder with restricted access, so nothing from it can be filed there.'
    stubFetch(() =>
        Promise.resolve({
          ok: false,
          status: 403,
          json: async () => ({ error: refusal, code: 'CONVERSATION_CONFINED', details: { action: 'filing' } }),
        }),
      )
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    await fileThroughDialog(user)

    await waitFor(() => expect(screen.getByTestId('save-to-project-error')).toBeInTheDocument())
    expect(screen.getByText(refusal)).toBeInTheDocument()
    expect(screen.queryByText('Filing failed. Please try again.')).not.toBeInTheDocument()
    expect(setCardDecision).not.toHaveBeenCalled()
  })

  it('keeps the card pending when filing fails, with the retry still offered', async () => {
    stubFetch(() =>
        Promise.resolve({
          ok: false,
          status: 502,
          json: async () => ({ error: 'Upstream service error', code: 'UPSTREAM_ERROR' }),
        }),
      )
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    await fileThroughDialog(user)

    await waitFor(() => expect(screen.getByTestId('save-to-project-error')).toBeInTheDocument())
    expect(screen.getByText('Filing failed. Please try again.')).toBeInTheDocument()
    expect(setCardDecision).not.toHaveBeenCalled()
    expect(screen.getByTestId('save-to-project-submit')).toBeInTheDocument()

    stubFetch(() =>
        Promise.resolve({
          ok: true,
          status: 201,
          json: async () => ({ documentId: 'doc-1', versionId: 'ver-1', state: 'draft', alreadyFiled: false }),
        }),
      )
    await user.click(screen.getByTestId('save-to-project-submit'))

    expect(await screen.findByRole('link', { name: 'Open in the project' })).toBeInTheDocument()
    await waitFor(() => expect(setCardDecision).toHaveBeenCalledWith('msg-1', 'document_draft-0', 'filed'))
  })

  it('takes no filing it could not keep', () => {
    render(<DocumentDraftCard {...DRAFT} messageId={undefined} decisionsMustPersist />)

    expect(screen.queryByRole('button', { name: 'File into the project' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View draft' })).toBeInTheDocument()
  })

  it('opens the reading surface with the fetched markdown', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            path: DRAFT.path,
            content: '# Aktenvermerk\n\nDer Text.',
            version: 3,
            bytes: 30,
          }),
        }),
      ),
    )
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    await user.click(screen.getByRole('button', { name: 'View draft' }))

    expect(await screen.findByTestId('document-draft-preview')).toBeInTheDocument()
    expect(screen.getByTestId('document-draft-preview-meta')).toHaveTextContent(DRAFT.path)
    expect(screen.getByTestId('document-draft-preview-meta')).toHaveTextContent('v3')
    expect(screen.getByTestId('document-draft-preview-meta')).toHaveTextContent('5 kB')
    expect(screen.getByTestId('document-draft-preview-content')).toHaveTextContent('Der Text.')
    expect(fetch).toHaveBeenCalledWith(
      '/api/conversations/conv-1/draft?path=%2Fentwuerfe%2Faktenvermerk-fluchtweg.md',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('retries a failed load from the surface, never as a bare error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 500,
          json: async () => ({ error: 'Upstream service error', code: 'UPSTREAM_ERROR' }),
        }),
      ),
    )
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    await user.click(screen.getByRole('button', { name: 'View draft' }))

    expect(await screen.findByTestId('document-draft-preview-error')).toBeInTheDocument()
    expect(screen.getByText('The draft could not be loaded.')).toBeInTheDocument()

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            path: DRAFT.path,
            content: '# Aktenvermerk\n\nDer Text.',
            version: 3,
            bytes: 30,
          }),
        }),
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByTestId('document-draft-preview-content')).toHaveTextContent(
      'Der Text.',
    )
  })

  it('stays closed when a press beside one of its dialogs dismisses it', async () => {
    stubFetch(() => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }))
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)
    const pressBeside = () => user.click(document.querySelector('[data-slot="dialog-overlay"]') as Element)

    await openSaveDialog(user)
    await pressBeside()
    await waitFor(() => expect(screen.queryByTestId('save-to-project')).not.toBeInTheDocument())
    expect(screen.queryByTestId('document-draft-preview')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('draft-menu'))
    await user.click(await screen.findByTestId('draft-delete'))
    await pressBeside()
    await waitFor(() => expect(screen.queryByTestId('draft-delete-confirm')).not.toBeInTheDocument())
    expect(screen.queryByTestId('document-draft-preview')).not.toBeInTheDocument()
  })
})

describe('DocumentDraftCard — an earlier card of a draft written again since', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn())
    stubbedLaterMessages = [{ id: 'msg-2', cards: [{ type: 'document_draft', ...DRAFT, version: 4 }] }]
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    stubbedLaterMessages = []
  })

  it('says it was revised since and offers nothing that would show or file the newer text', async () => {
    const user = userEvent.setup()
    render(<DocumentDraftCard {...DRAFT} />)

    expect(screen.getByTestId('document-draft-superseded')).toHaveTextContent(/^Revised since$/)
    expect(screen.queryByRole('button', { name: 'View draft' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'File into the project' })).not.toBeInTheDocument()
    await user.click(screen.getByText(DRAFT.title))
    expect(screen.queryByTestId('document-draft-preview')).not.toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not take a filed one to the project version of the newer text either', () => {
    render(<DocumentDraftCard {...FILED} filedDraftVersion={2} />)

    expect(screen.getByTestId('document-draft-superseded')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open in the project' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update in the project' })).not.toBeInTheDocument()
  })
})

describe('DocumentDraftCard — filed by the reader, after a reload', () => {
  const FILING = {
    documentId: 'doc-1',
    versionId: 'ver-1',
    state: 'published',
    alreadyFiled: true,
    folderId: 'f-plan',
    folderName: 'Planung',
    outcome: 'unchanged',
    versionNumber: 1,
    draftVersion: 3,
    revisionOf: null,
  }
  const draftFiledAt = (filing: Record<string, unknown> | null) => ({
    ok: true,
    status: 200,
    json: async () => ({ path: DRAFT.path, content: '# A', encoding: 'utf-8', version: 3, bytes: 3, filing }),
  })

  beforeEach(() => {
    vi.clearAllMocks()
    stubbedCardInteractions = {
      'document_draft-0': { decision: 'filed', decidedAt: '2026-09-11T10:00:00.000Z' },
    }
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(draftFiledAt(FILING))))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    stubbedCardInteractions = undefined
  })

  it('keeps the open link without another press, by reading where the draft is filed', async () => {
    render(<DocumentDraftCard {...DRAFT} />)

    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(
      `/api/conversations/conv-1/draft?path=${encodeURIComponent(DRAFT.path)}`,
    )
    expect(await screen.findByRole('link', { name: 'Open in the project' })).toHaveAttribute(
      'href',
      expect.stringContaining('doc-1'),
    )
    await waitFor(() => expect(screen.getByTestId('document-draft-state')).toHaveTextContent('Filed in “Planung”'))
    expect(filingCalls()).toHaveLength(0)
    expect(setCardDecision).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'File into the project' })).not.toBeInTheDocument()
  })

  it('offers the update of a draft written on since, and leaves the press to the person', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(draftFiledAt({ ...FILING, draftVersion: 2 }))))
    render(<DocumentDraftCard {...DRAFT} />)

    expect(await screen.findByRole('button', { name: 'Update in the project' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByTestId('document-draft-state')).toHaveTextContent('Changed since it was filed'),
    )
    expect(filingCalls()).toHaveLength(0)
  })

  it('offers filing again once the filed document is deleted, and does not bring it back by itself', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(draftFiledAt(null))))
    render(<DocumentDraftCard {...DRAFT} />)

    expect(await screen.findByRole('button', { name: 'File into the project' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('document-draft-state')).not.toHaveTextContent('Filed'))
    expect(filingCalls()).toHaveLength(0)
    expect(screen.queryByRole('link', { name: 'Open in the project' })).not.toBeInTheDocument()
  })

  it('keeps saying the draft is filed when the reading fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 502,
          json: async () => ({ error: 'Upstream service error', code: 'UPSTREAM_ERROR' }),
        }),
      ),
    )
    render(<DocumentDraftCard {...DRAFT} />)
    await waitFor(() => expect(fetch).toHaveBeenCalled())

    expect(screen.getByTestId('document-draft-state')).toHaveTextContent('Filed in the project')
    expect(screen.queryByTestId('document-draft-error')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'File into the project' })).not.toBeInTheDocument()
  })

  it('files nothing on mount while the card is still undecided', async () => {
    stubbedCardInteractions = undefined
    render(<DocumentDraftCard {...DRAFT} />)

    expect(await screen.findByRole('button', { name: 'File into the project' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('DocumentDraftCard — filed, and so signed off by the person who filed it', () => {
  beforeEach(() => {
    stubbedProjectId = 'proj-1'
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => vi.unstubAllGlobals())

  it('a filed card offers no draft preview — there is nothing unfiled left to read', () => {
    render(<DocumentDraftCard {...FILED} />)

    expect(screen.queryByRole('button', { name: 'View draft' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in the project' })).toBeInTheDocument()
  })

  it('takes a second press to the project once the document is already beside the conversation', () => {
    useFilePreviewStore.setState({ file: { id: 'doc-1' } as FileItem, mode: 'peek', hidden: false })
    render(<DocumentDraftCard {...FILED} />)
    const open = screen.getByRole('link', { name: 'Open in the project' })
    const navigates = open.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    expect(navigates).toBe(true)
    expect(openFiledDocument).not.toHaveBeenCalled()
    useFilePreviewStore.setState({ file: null, hidden: false, mode: 'modal' })
  })

  it('opens a filed personal document from the card body too, which has no project to open it beside', async () => {
    stubbedProjectId = null
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const user = userEvent.setup()
    render(<DocumentDraftCard {...FILED} />)
    await user.click(screen.getByText(`Created by ${PRODUCT_NAME}`))
    expect(assign).toHaveBeenCalledWith(expect.stringContaining('doc-1'))
  })

  for (const versionState of ['draft', 'in_review', 'changes_requested', 'published', 'superseded', 'discarded'] as const) {
    it(`offers no submit and names no review state for a filing that is ${versionState}`, () => {
      render(<DocumentDraftCard {...FILED} versionState={versionState} />)

      expect(screen.queryByRole('button', { name: /approval/i })).not.toBeInTheDocument()
      expect(screen.getByTestId('document-draft-state')).toHaveTextContent(/^Filed in the project$/)
      expect(screen.getByRole('link', { name: 'Open in the project' })).toBeInTheDocument()
    })
  }
})
