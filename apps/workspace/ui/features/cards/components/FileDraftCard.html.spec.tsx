import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { FileDraftCard } from './FileDraftCard'
import { FileDraftViewer } from './FileDraftViewer'
import { ViewDraftCard } from './ViewDraftCard'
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

const life = vi.hoisted(() => ({ superseded: false }))
vi.mock('../hooks/use-draft-life', async (actual) => {
  const real = await actual<typeof import('../hooks/use-draft-life')>()
  return {
    ...real,
    useDraftLife: (input: Parameters<typeof real.useDraftLife>[0]) => ({
      ...real.useDraftLife(input),
      ...(life.superseded ? { superseded: true } : {}),
    }),
  }
})

describe('an HTML draft', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    view.props = null
    view.dialog = null
    life.superseded = false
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

describe('a page show_view made', () => {
  const VIEW = { title: 'Flächenvergleich', path: '/drafts/flaechenvergleich.html', version: 2 }

  beforeEach(() => {
    vi.clearAllMocks()
    view.props = null
    life.superseded = false
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ path: VIEW.path, content: '<p>quelle</p>', version: 2, bytes: 13 }) })
  })

  it('is the view itself, with no file chrome and the title as its hidden name', () => {
    render(<ViewDraftCard {...VIEW} />)

    const figure = screen.getByTestId('view-draft')
    expect(figure).toHaveAttribute('data-state', 'live')
    expect(screen.getByRole('figure', { name: 'Flächenvergleich' })).toBe(figure)
    expect(screen.queryByTestId('file-draft-card')).toBeNull()
    expect(screen.queryByText('Draft in this chat')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull()
    expect(screen.queryByText('Download')).toBeNull()
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull()
  })

  it('keeps source and download behind the view, on the view route of the conversation', async () => {
    render(<ViewDraftCard {...VIEW} />)

    expect(view.props?.source).toEqual({ src: '/api/conversations/conv-1/draft/view?path=%2Fdrafts%2Fflaechenvergleich.html&v=2' })
    expect(view.props?.download).toMatchObject({ name: 'flaechenvergleich.html' })
    await expect(view.props?.loadSource()).resolves.toBe('<p>quelle</p>')
  })

  it('says so in one line once it was revised further down', () => {
    life.superseded = true
    render(<ViewDraftCard {...VIEW} />)

    expect(screen.getByTestId('view-draft')).toHaveAttribute('data-state', 'superseded')
    expect(screen.queryByTestId('html-view')).toBeNull()
  })

  it('says so in one line once it was deleted', () => {
    render(<ViewDraftCard {...VIEW} removed />)

    expect(screen.getByTestId('view-draft')).toHaveAttribute('data-state', 'removed')
    expect(screen.getByText('View deleted')).toBeInTheDocument()
    expect(screen.queryByTestId('html-view')).toBeNull()
  })
})

describe('an HTML file the agent wrote as a file', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    life.superseded = false
  })

  it('keeps the file card with open and download', () => {
    render(<FileDraftCard {...HTML} />)

    expect(screen.getByTestId('file-draft-card')).toHaveAttribute('data-format', 'html')
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /download/i })).toBeInTheDocument()
    expect(screen.queryByTestId('view-draft')).toBeNull()
  })
})
