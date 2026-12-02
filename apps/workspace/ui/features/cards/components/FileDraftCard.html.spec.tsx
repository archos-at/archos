import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { FileDraftCard } from './FileDraftCard'
import { FileDraftViewer } from './FileDraftViewer'
import { draftFileType } from '@/lib/conversations/draft-media'
import { draftFileUrls } from '../lib/document-draft-preview'

vi.mock('@/features/chat/store', () => {
  const state = () => ({
    projectId: 'proj-1',
    setCardDecision: vi.fn(),
    setComposerPrefill: vi.fn(),
    currentConversation: { id: 'conv-1', messages: [{ id: 'msg-1' }] },
    conversations: [],
  })
  const useChatStore = (selector: (s: unknown) => unknown) => selector(state())
  useChatStore.getState = state
  return { useChatStore }
})
vi.mock('@/features/documents/lib/open-filed-document', () => ({ openFiledDocument: vi.fn() }))
vi.mock('@/hooks/use-seen-once', () => ({ useSeenOnce: () => [() => {}, true] }))
vi.mock('@/features/knowledge/file-preview', () => ({
  useFileThumbnailState: () => ({ source: null, state: 'idle' }),
  PdfViewerDialog: () => null,
}))

type Shown = { source?: unknown; download: { href: string; name: string }; loadSource: () => Promise<string> }
const view = vi.hoisted(() => ({ props: null as null | Shown, dialog: null as null | Shown }))
vi.mock('@/features/html-views/lazy', () => ({
  LazyHtmlView: (props: Record<string, unknown>) => {
    view.props = props as unknown as Shown
    return <div data-testid="html-view" />
  },
  LazyHtmlViewDialog: (props: { open: boolean } & Record<string, unknown>) => {
    view.dialog = props as unknown as Shown
    return props.open ? <div data-testid="html-view-dialog" /> : null
  },
}))

const fetchMock = vi.fn()

const HTML = {
  title: 'Übersicht.html',
  path: '/drafts/Übersicht.html',
  bytes: 900,
  version: 2,
  cardKey: 'document_draft-0',
  messageId: 'msg-1',
}

describe('an HTML draft', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    view.props = null
    view.dialog = null
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ path: '/drafts/x.html', content: '<p>quelle</p>', version: 2, bytes: 13 }) })
  })

  it('shows inline from the view route of the conversation, with the download beside it', () => {
    render(<FileDraftCard {...HTML} />)

    expect(screen.getByTestId('file-draft-view')).toBeInTheDocument()
    expect(view.props?.source).toEqual({
      src: '/api/conversations/conv-1/draft/view?path=%2Fdrafts%2F%C3%9Cbersicht.html&v=2',
    })
    expect(view.props?.source).not.toHaveProperty('html')
    expect(view.props?.download).toMatchObject({ name: 'Übersicht.html' })
    expect(view.props?.download.href).toContain('/draft/download?path=')
  })

  it('reads the source for the viewer from the draft, not from the view', async () => {
    render(<FileDraftCard {...HTML} />)

    await expect(view.props?.loadSource()).resolves.toBe('<p>quelle</p>')
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/conversations/conv-1/draft?path=')
  })

  it('shows no inline view for a file that is not HTML', () => {
    render(<FileDraftCard {...HTML} title="a.md" path="/drafts/a.md" />)
    expect(screen.queryByTestId('file-draft-view')).toBeNull()
  })

  it('opens the viewer as a dialog on the view route', async () => {
    const user = userEvent.setup()
    const type = draftFileType(HTML.path)!
    const onClose = vi.fn()
    render(
      <FileDraftViewer
        open
        onClose={onClose}
        type={type}
        name={HTML.title}
        title={HTML.title}
        path={HTML.path}
        version={2}
        bytes={900}
        conversationId="conv-1"
        urls={draftFileUrls('conv-1', HTML.path, 2)}
      />,
    )

    expect(screen.getByTestId('html-view-dialog')).toBeInTheDocument()
    expect(view.dialog?.source).toEqual({ src: draftFileUrls('conv-1', HTML.path, 2).view })
    expect(view.dialog?.download.href).toContain('/draft/download')
    await user.click(document.body)
  })
})
