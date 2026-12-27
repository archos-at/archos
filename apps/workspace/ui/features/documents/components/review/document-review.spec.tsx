import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@/test-utils'
import { server } from '@/mocks/server'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import type { RoomFrame } from '@/lib/annotations/room-types'
import type { AnnotationView } from '@/lib/annotations/types'
import { useDocumentReview, type ReviewRevision } from '../../hooks/use-document-review'
import type { RoomTransport } from '../../hooks/use-document-room'
import { DocumentReviewMode } from './document-review'
import { GuestAccessProvider } from './guests/guest-access'
import { useDraftWritten } from './thread-card/draft-written'
import { REVIEW_TOASTER } from './review-toaster'
import { useChatStore } from '@/features/chat/store'
import { PRODUCT_NAME } from '@/lib/brand'

beforeEach(() => useChatStore.setState({ currentUserId: 'user_me' }))

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() }))
vi.mock('sonner', async (importOriginal) => ({ ...(await importOriginal<typeof import('sonner')>()), toast: toastMock }))

vi.mock('@/features/knowledge/components/pdf-document-view', () => ({
  PdfDocumentView: ({ pageOverlay, toolbarLead }: { pageOverlay?: (page: number) => ReactNode; toolbarLead?: ReactNode }) => (
    <div>
      <div data-testid="pdf-floating-toolbar">{toolbarLead}</div>
      <div style={{ position: 'relative', width: 800, height: 600 }}>
        <div>{pageOverlay?.(1)}</div>
      </div>
    </div>
  ),
}))

const view = (overrides: Partial<AnnotationView>): AnnotationView => ({
  id: 'ann_1',
  documentId: 'doc_1',
  number: 1,
  page: 1,
  shape: 'point',
  x: 0.25,
  y: 0.5,
  w: null,
  h: null,
  kind: 'defect',
  body: 'Tür ohne Feuerwiderstandsklasse',
  basis: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  assigneeName: null,
  dueOn: null,
  revisionNumber: 2,
  onCurrentRevision: true,
  createdBy: 'user_me',
  createdByName: 'Miriam Hofer',
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
  acceptedBy: null,
  acceptedByName: null,
  closedBy: null,
  closedByName: null,
  closedAt: null,
  delegatedBy: null,
  delegatedByName: null,
  delegatedAt: null,
  replies: [],
  canEdit: true,
  canDelete: true,
  ...overrides,
})

const room = (): RoomTransport => ({
  connect({ onFrame, onOpen }) {
    onOpen()
    onFrame({ kind: 'welcome', self: { userId: 'user_me', name: 'Miriam Hofer', kind: 'person' } } as RoomFrame)
    return () => {}
  },
  post: () => {},
})

function Host({
  popoutHref,
  onOpenChange = () => {},
  revision = null,
  protocolFiling = null,
}: {
  popoutHref?: string | null
  onOpenChange?: (open: boolean) => void
  revision?: ReviewRevision | null
  protocolFiling?: { projectId: string; folderId: string | null } | null
}) {
  const [transport] = useState(room)
  const review = useDocumentReview('doc_1', { enabled: true, transport, revision })
  return (
    <DocumentReviewMode
      open
      onOpenChange={onOpenChange}
      review={review}
      documentName="Grundriss.pdf"
      canPickAssignee={false}
      popoutHref={popoutHref}
      protocolFiling={protocolFiling}
    />
  )
}

const serve = (annotations: AnnotationView[]) =>
  server.use(
    http.get('/api/documents/:id/annotations', () => HttpResponse.json({ annotations, canAnnotate: true, pilotiWakes: false }))
  )

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('filing the Protokoll', () => {
  const FILING = { projectId: 'proj_1', folderId: 'folder_plans' }
  const served = (canAnnotate: boolean) =>
    server.use(
      http.get('/api/documents/:id/annotations', () =>
        HttpResponse.json({ annotations: [view({ id: 'm1' })], canAnnotate, pilotiWakes: false })
      )
    )

  it('offers „Im Projekt ablegen“ to whoever may write the document’s folder', async () => {
    served(true)
    const user = userEvent.setup()
    render(<Host protocolFiling={FILING} />)
    await user.click(await screen.findByRole('button', { name: 'Export annotations' }))

    expect(await screen.findByRole('menuitem', { name: 'File in the project' })).toBeInTheDocument()
  })

  it('offers only the download to a reader who may not write there: the upload would refuse them', async () => {
    served(false)
    const user = userEvent.setup()
    render(<Host protocolFiling={FILING} />)
    await user.click(await screen.findByRole('button', { name: 'Export annotations' }))

    expect(await screen.findByRole('menuitem', { name: 'PDF' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'File in the project' })).not.toBeInTheDocument()
  })
})

describe('the header', () => {
  it('says when another document replaces this one, and when this one replaces another', async () => {
    serve([])
    const replaced = render(
      <Host revision={{ replacedBy: { id: 'doc_c', filename: 'Grundriss Index C.pdf' }, replaces: [] }} />
    )
    expect(await screen.findByText(/Replaced by “Grundriss Index C\.pdf”/)).toBeInTheDocument()
    replaced.unmount()

    render(<Host revision={{ replacedBy: null, replaces: [{ id: 'doc_b', filename: 'Grundriss Index B.pdf' }] }} />)
    expect(await screen.findByText(/Replaces “Grundriss Index B\.pdf”/)).toBeInTheDocument()
  })
})

describe('the tools', () => {
  it('puts Annotate down when it is picked again: the palette is back on selecting', async () => {
    serve([])
    render(<Host />)
    await screen.findByTestId('review-empty')
    const button = screen.getByTestId('review-tool-annotate')

    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('review-tool-hint')).toHaveTextContent('Drag a frame around the detail · Esc cancels')

    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('review-tool-hint')).toBeNull()
  })
})

describe('going through the proposals', () => {
  it('says where the proposal in hand stands, and moves on once it is decided', async () => {
    let marks = [
      view({ id: 'p1', number: 1, authorKind: 'piloti', status: 'proposed', body: 'Erster Befund' }),
      view({ id: 'p2', number: 2, authorKind: 'piloti', status: 'proposed', body: 'Zweiter Befund' }),
      view({ id: 'p3', number: 3, authorKind: 'piloti', status: 'proposed', body: 'Dritter Befund' }),
    ]
    serve(marks)
    server.use(
      http.patch('/api/documents/:id/annotations/:annotationId', ({ params }) => {
        marks = marks.map((mark) => (mark.id === params.annotationId ? { ...mark, status: 'open', acceptedBy: 'user_me' } : mark))
        return HttpResponse.json({ annotation: marks.find((mark) => mark.id === params.annotationId) })
      })
    )
    render(<Host />)

    await userEvent.click(await screen.findByTestId('review-walk-proposals'))
    let thread = await screen.findByTestId('review-thread')
    expect(within(thread).getByTestId('thread-walk')).toHaveTextContent('1/3')
    expect(within(thread).getByText('Erster Befund')).toBeInTheDocument()

    await userEvent.click(within(thread).getByTestId('thread-accept'))
    await waitFor(() => expect(within(screen.getByTestId('review-thread')).getByText('Zweiter Befund')).toBeInTheDocument())
    thread = screen.getByTestId('review-thread')
    expect(within(thread).getByTestId('thread-walk')).toHaveTextContent('1/2')

    await userEvent.click(within(thread).getByTestId('thread-walk-next'))
    expect(within(screen.getByTestId('review-thread')).getByText('Dritter Befund')).toBeInTheDocument()
    expect(screen.getByTestId('thread-walk')).toHaveTextContent('2/2')
  })
})

describe('deciding by a key', () => {
  type Toasted = [string, { action: { label: string; onClick: () => void }; duration: number; toasterId?: string }]
  const lastToast = () => toastMock.mock.calls.at(-1) as Toasted

  beforeEach(() => {
    toastMock.mockClear()
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const patches = () => {
    const patched: unknown[] = []
    server.use(
      http.patch('/api/documents/:id/annotations/:annotationId', async ({ request, params }) => {
        const body = (await request.json()) as { status: AnnotationView['status'] }
        patched.push(body)
        return HttpResponse.json({ annotation: view({ id: String(params.annotationId), authorKind: 'piloti', status: body.status }) })
      })
    )
    return patched
  }

  it('takes ⌫ on a proposal back with „Rückgängig": shown dismissed at once, nothing sent, the proposal back', async () => {
    serve([view({ id: 'p1', number: 4, authorKind: 'piloti', status: 'proposed' })])
    const patched = patches()
    render(<Host />)
    await screen.findByTestId('review-row')

    fireEvent.keyDown(window, { key: 'j' })
    await screen.findByTestId('review-thread')
    fireEvent.keyDown(window, { key: 'Backspace' })

    await waitFor(() => expect(toastMock).toHaveBeenCalled())
    const [message, options] = lastToast()
    expect(message).toBe('Annotation 4 dismissed')
    expect(options.action.label).toBe('Undo')
    expect(screen.getByTestId('review-thread')).toHaveTextContent('Dismissed')
    expect(options.toasterId).toBe(REVIEW_TOASTER)
    expect(within(screen.getByTestId('review-canvas')).getByRole('region', { name: /Notifications/ })).toBeInTheDocument()

    act(() => options.action.onClick())
    await act(async () => {
      vi.advanceTimersByTime(6_000)
    })
    expect(patched).toEqual([])
    expect(screen.getByTestId('thread-accept')).toBeInTheDocument()
  })

  it('sends E on an open mark once the window closes, with the status the card showed', async () => {
    serve([view({ id: 'ann_1', number: 2 })])
    const patched = patches()
    render(<Host />)
    await screen.findByTestId('review-row')

    fireEvent.keyDown(window, { key: 'j' })
    await screen.findByTestId('review-thread')
    fireEvent.keyDown(window, { key: 'e' })
    await waitFor(() => expect(toastMock).toHaveBeenCalled())
    expect(lastToast()[0]).toBe('Annotation 2 resolved')
    expect(patched).toEqual([])

    await act(async () => {
      vi.advanceTimersByTime(6_000)
    })
    await waitFor(() => expect(patched).toEqual([{ status: 'resolved', expectedStatus: 'open' }]))
  })
})

describe('the right-click menus (v13)', () => {
  const sheetOf = async () => {
    const sheet = (await screen.findByTestId('review-layer-1')).parentElement!.parentElement!
    vi.spyOn(sheet, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect)
    return sheet
  }

  it('on the paper: annotates at the spot, and copies a link that opens the review there', async () => {
    serve([view({ id: 'ann_1' })])
    const writeText = vi.fn((_text: string) => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<Host popoutHref="/app/projects/p1/files?doc=doc_1&review=1" />)
    await screen.findByTestId('review-row')
    const sheet = await sheetOf()

    fireEvent.contextMenu(sheet, { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')
    expect(within(menu).getByRole('menuitem', { name: /Annotate here/ })).toHaveTextContent('C')
    await act(async () => {
      await userEvent.click(within(menu).getByRole('menuitem', { name: /Copy link to this spot/ }))
    })
    const url = new URL(writeText.mock.calls[0][0])
    expect(url.searchParams.get('spot')).toBe('1:0.2500:0.5000')

    fireEvent.contextMenu(sheet, { clientX: 200, clientY: 300 })
    await userEvent.click(await screen.findByRole('menuitem', { name: /Annotate here/ }))
    expect(await screen.findByTestId('review-draft')).toBeInTheDocument()
  })

  it('follows the tool in hand, as the open file’s menu does: with C taken, annotate here or put it down', async () => {
    serve([view({ id: 'ann_1' })])
    render(<Host />)
    await screen.findByTestId('review-row')
    const sheet = await sheetOf()

    fireEvent.keyDown(window, { key: 'c' })
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    fireEvent.contextMenu(sheet, { clientX: 200, clientY: 300 })
    const menu = await screen.findByTestId('review-sheet-menu')
    expect(within(menu).getByRole('menuitem', { name: /Annotate here/ })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: /Cancel/ })).toHaveTextContent('Esc')
    expect(within(menu).queryByRole('menuitem', { name: /Copy link to this spot/ })).toBeNull()
  })
})

describe('pins that would cover each other', () => {
  it('stack into one „2×“ that lists them, and opens the one picked', async () => {
    const restore = installLayoutObservers({ frameWidth: 400, frameHeight: 300 })
    try {
      serve([
        view({ id: 'ann_1', number: 23, body: 'Door swing' }),
        view({ id: 'ann_2', number: 24, x: 0.26, body: 'Sill height' }),
      ])
      render(<Host />)
      const stack = await screen.findByTestId('review-pin-stack')
      expect(stack).toHaveTextContent('2×')
      expect(stack).toHaveAccessibleName('2 annotations here: 23, 24')
      expect(screen.queryByTestId('review-pin')).toBeNull()

      await userEvent.click(stack)
      const [, second] = await screen.findAllByTestId('review-pin-stack-item')
      expect(second).toHaveTextContent('Sill height')
      await userEvent.click(second)
      expect(await screen.findByTestId('review-thread')).toHaveTextContent('Sill height')
    } finally {
      restore()
    }
  })
})

describe('Escape', () => {
  it('steps back one thing at a time through the real dialog: the draft, the tool, the card, then the review', async () => {
    serve([view({ id: 'ann_1' })])
    const onOpenChange = vi.fn()
    render(<Host onOpenChange={onOpenChange} />)
    await screen.findByTestId('review-row')

    await userEvent.keyboard('c')
    const capture = await screen.findByTestId('review-capture')
    vi.spyOn(capture, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect)
    capture.setPointerCapture = () => {}
    fireEvent.pointerDown(capture, { button: 0, clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(capture, { clientX: 100, clientY: 100, pointerId: 1 })
    expect(await screen.findByTestId('review-draft')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('review-draft')).toBeNull())
    expect(screen.getByTestId('review-tool-annotate')).toHaveAttribute('aria-pressed', 'true')

    await userEvent.keyboard('{Escape}')
    expect(screen.getByTestId('review-tool-annotate')).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(screen.getByTestId('review-row'))
    expect(await screen.findByTestId('review-thread')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('review-thread')).toBeNull())
    expect(onOpenChange).not.toHaveBeenCalled()

    await userEvent.keyboard('{Escape}')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

function servePosts(annotations: AnnotationView[]) {
  const created: Array<Record<string, unknown>> = []
  server.use(
    http.get('/api/documents/:id/annotations', () => HttpResponse.json({ annotations, canAnnotate: true, pilotiWakes: false })),
    http.post('/api/documents/:id/annotations', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      created.push(body)
      return HttpResponse.json({ annotation: view({ id: 'ann_new', number: 9, ...body }) }, { status: 201 })
    })
  )
  return created
}

describe("the keyboard's crosshair", () => {
  it('sets a point with the arrows and Enter, through the same draft a click makes', async () => {
    const created = servePosts([])
    render(<Host />)
    await screen.findByTestId('review-empty')

    await userEvent.keyboard('c')
    const aim = await screen.findByRole('application', { name: /Choose a spot/ })
    await waitFor(() => expect(aim).toHaveFocus())
    expect(screen.getByTestId('review-tool-hint')).toHaveTextContent('Click or ↵ · Arrow keys · Esc')
    expect(screen.getByTestId('review-tool-hint')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTestId('review-tool-hint')).not.toHaveAttribute('role')

    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{Shift>}{ArrowDown}{/Shift}')
    expect(aim).toHaveTextContent('Page 1, 53 % from the left, 55 % from the top')
    await userEvent.keyboard('{Enter}')

    const body = await screen.findByTestId('review-draft-body')
    await waitFor(() => expect(body).toHaveFocus())
    expect(screen.queryByRole('radio')).toBeNull()
    await userEvent.keyboard('Kote fehlt{Enter}')
    await waitFor(() => expect(created).toHaveLength(1))
    expect(created[0]).toMatchObject({ page: 1, shape: 'point', x: 0.53, y: 0.55 })
  })

  it('draws a box: Enter holds a corner, the arrows draw it out, Enter sets it', async () => {
    const created = servePosts([])
    render(<Host />)
    await screen.findByTestId('review-empty')

    await userEvent.keyboard('r')
    const aim = await screen.findByRole('application', { name: /Choose a region/ })
    await waitFor(() => expect(aim).toHaveFocus())
    await userEvent.keyboard('{Enter}{Shift>}{ArrowRight}{ArrowRight}{ArrowDown}{/Shift}')
    expect(screen.getByTestId('review-aim-box')).toBeInTheDocument()
    await userEvent.keyboard('{Enter}')

    await userEvent.type(await screen.findByTestId('review-draft-body'), 'Stiege{Enter}')
    await waitFor(() => expect(created).toHaveLength(1))
    expect(created[0]).toMatchObject({ shape: 'region', x: 0.5, y: 0.5, w: 0.1, h: 0.05 })
  })

  it('takes a held Enter as one press: its repeats neither hold a corner nor set a point', async () => {
    serve([])
    render(<Host />)
    await screen.findByTestId('review-empty')
    await userEvent.keyboard('r')
    const aim = await screen.findByRole('application', { name: /Choose a region/ })
    fireEvent.keyDown(aim, { key: 'Enter', repeat: true })
    expect(screen.queryByTestId('review-aim-box')).toBeNull()
    fireEvent.keyDown(aim, { key: 'Enter' })
    expect(screen.getByTestId('review-aim-box')).toBeInTheDocument()
    fireEvent.keyDown(aim, { key: 'Enter', repeat: true })
    expect(screen.queryByTestId('review-draft')).toBeNull()
  })
})

describe('the focus', () => {
  it('goes into a card a key opened, and back to what had it when the card closes', async () => {
    serve([view({ id: 'ann_1' })])
    render(<Host />)
    const trigger = await screen.findByTestId('review-group-toggle')
    trigger.focus()

    await userEvent.keyboard('j')
    const card = await screen.findByTestId('review-thread')
    await waitFor(() => expect(card).toHaveFocus())

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('review-thread')).toBeNull())
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('goes into the card of a pin opened with Enter', async () => {
    serve([view({ id: 'ann_1' })])
    render(<Host />)
    const pin = await screen.findByTestId('review-pin')
    pin.focus()
    fireEvent.click(pin, { detail: 0 })
    const card = await screen.findByTestId('review-thread')
    await waitFor(() => expect(card).toHaveFocus())
  })

  it('takes the focus on the card itself, so the Enter after J resolves nothing by accident', async () => {
    const patched: unknown[] = []
    serve([view({ id: 'ann_1' })])
    server.use(
      http.patch('/api/documents/:id/annotations/:annotationId', async ({ request }) => {
        patched.push(await request.json())
        return HttpResponse.json({ annotation: view({ id: 'ann_1', status: 'resolved' }) })
      })
    )
    render(<Host />)
    await screen.findByTestId('review-row')

    await userEvent.keyboard('j')
    const card = await screen.findByRole('dialog', { name: /Annotation\s*#1/ })
    await waitFor(() => expect(card).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))

    expect(patched).toEqual([])
    expect(screen.getByRole('dialog', { name: /Annotation\s*#1/ })).toBeInTheDocument()
  })

  it('answers a key that lands on the card already open at once, and leaves nothing for a later click to take', async () => {
    serve([view({ id: 'ann_1', number: 1 }), view({ id: 'ann_2', number: 2, x: 0.7 })])
    render(<Host />)
    const rows = await screen.findAllByTestId('review-row')
    fireEvent.click(rows[0] as HTMLElement, { detail: 0 })
    await waitFor(() => expect(screen.getByTestId('review-thread')).toHaveFocus())
    fireEvent.click(rows[0] as HTMLElement, { detail: 0 })
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))

    const pin = screen.getAllByTestId('review-pin').find((node) => node.getAttribute('aria-label')?.startsWith('Annotation 2'))
    await userEvent.click(pin as HTMLElement)
    await waitFor(() => expect(screen.getByRole('dialog', { name: /#2/ })).toBeInTheDocument())
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    expect(screen.getByTestId('review-thread')).not.toHaveFocus()
  })

  it('stays where a pointer put it: a card opened by a click takes nothing', async () => {
    serve([view({ id: 'ann_1' })])
    render(<Host />)
    await userEvent.click(await screen.findByTestId('review-pin'))
    const card = await screen.findByTestId('review-thread')
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    expect(card.contains(document.activeElement)).toBe(false)
  })
})

describe('pins and cards to a screen reader', () => {
  it('a pin says its state and opens a dialog; the card is named by its header', async () => {
    serve([
      view({ id: 'ann_1', number: 1 }),
      view({ id: 'ann_p', number: 2, x: 0.6, authorKind: 'piloti', status: 'proposed', createdByName: 'Miriam Hofer' }),
    ])
    render(<Host />)
    const pins = await screen.findAllByTestId('review-pin')
    const proposal = pins.find((pin) => pin.getAttribute('aria-label')?.startsWith('Annotation 2'))
    expect(proposal?.getAttribute('aria-label')).toContain('proposal')
    expect(proposal).toHaveAttribute('aria-haspopup', 'dialog')
    expect(proposal).toHaveAttribute('aria-expanded', 'false')
    expect(proposal).not.toHaveAttribute('aria-pressed')

    await userEvent.click(pins[0] as HTMLElement)
    expect(await screen.findByRole('dialog', { name: /Annotation\s*#1/ })).toBeInTheDocument()
    expect(pins[0]).toHaveAttribute('aria-expanded', 'true')
  })

  it('opens one group of the list at a time with a disclosure button, never tabs, its count in the text face (ticket #38)', async () => {
    serve([view({ id: 'ann_1' }), view({ id: 'ann_2', number: 2, status: 'resolved' })])
    render(<Host />)
    await screen.findByTestId('review-row')
    expect(screen.queryByRole('tab')).toBeNull()
    const [open, closed] = screen.getAllByTestId('review-group-toggle')
    expect(open).toHaveAttribute('aria-expanded', 'true')
    expect(closed).toHaveAttribute('aria-expanded', 'false')
    expect(closed).toHaveTextContent(/^Closed · 1$/)
    expect(closed.querySelector('.font-mono')).toBeNull()

    await userEvent.click(closed)
    expect(open).toHaveAttribute('aria-expanded', 'false')
    expect(closed).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('the list beside the sheet', () => {
  const reread: { current: (() => void) | null } = { current: null }
  function ListHost() {
    const [transport] = useState(room)
    const review = useDocumentReview('doc_1', { enabled: true, transport })
    reread.current = review.retry
    return <DocumentReviewMode open onOpenChange={() => {}} review={review} documentName="Grundriss.pdf" canPickAssignee={false} />
  }
  const column = () => screen.getByTestId('review-list-column')
  const toggle = () => screen.getByTestId('review-list-open')

  it('stays folded while the document has no marks, and stands up when the first one arrives', async () => {
    serve([])
    render(<ListHost />)
    await screen.findByTestId('review-empty')
    expect(column()).not.toBeVisible()
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(toggle()).not.toHaveAttribute('aria-haspopup')

    serve([view({ id: 'a1' })])
    act(() => reread.current?.())

    await waitFor(() => expect(column()).toBeVisible())
    expect(within(column()).getByTestId('review-row')).toBeInTheDocument()
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
  })

  it('stands beside the sheet at once on a document that has marks, done ones too', async () => {
    serve([view({ id: 'a1', status: 'resolved' })])
    render(<ListHost />)
    await waitFor(() => expect(column()).toBeVisible())
  })

  it('opens and folds on the reader’s word, and keeps to it when marks come and go', async () => {
    serve([])
    render(<ListHost />)
    await screen.findByTestId('review-empty')

    await userEvent.click(toggle())
    expect(column()).toBeVisible()
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')

    await userEvent.click(toggle())
    expect(column()).not.toBeVisible()

    serve([view({ id: 'a1' })])
    act(() => reread.current?.())
    await waitFor(() => expect(toggle()).toHaveAccessibleName(/^Annotations: 1 open annotation/))
    expect(column()).not.toBeVisible()
  })
})

describe('the list on a phone', () => {
  const realMatchMedia = window.matchMedia
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query === '(min-width: 1024px)' ? false : realMatchMedia(query).matches,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    window.matchMedia = realMatchMedia
  })

  it('shows the open marks, as „offen“ counts them, and names the whole sentence', async () => {
    serve([
      view({ id: 'a1' }),
      view({ id: 'a2', number: 2, x: 0.4 }),
      view({ id: 'p1', number: 3, x: 0.6, authorKind: 'piloti', status: 'proposed' }),
    ])
    render(<Host />)
    await screen.findAllByTestId('review-row')
    const button = screen.getByTestId('review-list-open')
    expect(button).toHaveAccessibleName(`Annotations: 2 open annotations and 1 proposal from ${PRODUCT_NAME}`)
  })
})

describe('a mark’s link', () => {
  const copied = async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await userEvent.click(await screen.findByTestId('review-row'))
    const thread = await screen.findByTestId('review-thread')
    await userEvent.click(within(thread).getByRole('button', { name: 'More' }))
    await act(async () => {
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }))
    })
    return new URL(writeText.mock.calls[0][0])
  }

  it('is the mark on its shelf, without the tool in hand or the page this reader came from', async () => {
    const before = window.location.href
    window.history.replaceState(null, '', '/app/projects/p1/files?doc=doc_1&review=1&mark=ann_1&tool=point&back=%2Fapp%2Finbox')
    try {
      serve([view({ id: 'ann_1' })])
      render(<Host popoutHref="/app/projects/p1/files?doc=doc_1&review=1" />)
      const url = await copied()
      expect(`${url.pathname}${url.search}`).toBe('/app/projects/p1/files?doc=doc_1&review=1&mark=ann_1')
    } finally {
      window.history.replaceState(null, '', before)
    }
  })

  it('is this page’s, at the mark, where the review has no shelf of its own to open on', async () => {
    const before = window.location.href
    window.history.replaceState(null, '', '/app/office-shelf?doc=doc_1&review=1&tool=region&back=%2Fapp%2Finbox&folder=f1')
    try {
      serve([view({ id: 'ann_1' })])
      render(<Host />)
      const url = await copied()
      expect(`${url.pathname}${url.search}`).toBe('/app/office-shelf?doc=doc_1&folder=f1&review=1&mark=ann_1')
    } finally {
      window.history.replaceState(null, '', before)
    }
  })
})

describe('opening the review reads the news about new marks', () => {
  it('reads the document’s „15 Anmerkungen gesetzt“ rows, which no pin’s dot carries', async () => {
    const reads: unknown[] = []
    serve([view({ id: 'm1' })])
    server.use(
      http.post('/api/inbox/read', async ({ request }) => {
        reads.push(await request.json())
        return HttpResponse.json({ affected: 1, pending: 0 })
      })
    )
    render(<Host />)
    await waitFor(() => expect(reads).toContainEqual({ resourceType: 'document', resourceId: 'doc_1', marksSet: true }))
  })
})

describe('a draft the person has written in', () => {
  it('tells the plan so, and stops telling it once the text is gone', async () => {
    serve([])
    const written = renderHook(() => useDraftWritten('doc_1'))
    render(<Host />)
    await screen.findByTestId('review-empty')
    await userEvent.keyboard('c')
    await waitFor(() => expect(screen.getByRole('application', { name: /Choose a spot/ })).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    const body = await screen.findByTestId('review-draft-body')
    expect(written.result.current).toBe(false)

    await userEvent.type(body, 'Kote')
    await waitFor(() => expect(written.result.current).toBe(true))
    await userEvent.clear(body)
    await waitFor(() => expect(written.result.current).toBe(false))
  })
})

describe('the review page of a guest', () => {
  const session = {
    guest: { id: 'guest_lena', name: 'Lena Gruber', label: null },
    document: { id: 'doc_1', name: 'Ground floor', picture: false },
    reviewOpen: true,
    expiresAt: '2026-12-05T09:00:00.000Z',
  }

  it('offers no cursor chat and no export, which would reach nobody', async () => {
    serve([view({})])
    render(
      <GuestAccessProvider session={session}>
        <Host />
      </GuestAccessProvider>
    )
    await screen.findByTestId('review-row')

    expect(screen.queryByTestId('review-tool-chat')).toBeNull()
    expect(screen.queryByTestId('review-export')).toBeNull()
    fireEvent.keyDown(window, { key: '/' })
    expect(screen.queryByTestId('cursor-chat')).toBeNull()
  })
})
