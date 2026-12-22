import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { askFrameOn, dropAskFrame, regionOf } from '@/features/chat/ask-frame'
import { EMPTY_REVISION_LINKS } from '@/lib/documents/revision-links'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { layOutPdfPages } from '@/test-utils/pdf-page-layout'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { json, LINKED, mark, PLAN, QUESTION, serve, sheet } from './document-view-changes.fixtures'
import { KITCHEN, read } from './plan-rooms.fixtures'

const pdf = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(pdf))
vi.mock('@/features/knowledge/lib/picture-page', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/knowledge/lib/picture-page')>()),
  fetchPageDocument: async () => new TextEncoder().encode('%PDF-1.4\n'),
}))

const captured = vi.hoisted(() => ({ events: [] as Array<{ event: string; properties: unknown }> }))
vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: (event: string, properties: unknown) => captured.events.push({ event, properties }),
}))

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), push: vi.fn<(href: string) => void>() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => nav.params,
}))

const KITCHEN_AT = { clientX: 250, clientY: 250, pointerType: 'mouse', pointerId: 1, button: 0 }
const SHEET = { left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, x: 0, y: 0, toJSON: () => ({}) }

function measureSheet() {
  const rect = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function measured(this: HTMLElement) {
    return this.dataset.testid?.startsWith('plan-frame-layer') ? (SHEET as DOMRect) : rect.call(this)
  })
}

function dragFrom(target: HTMLElement) {
  fireEvent.pointerDown(target, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 200 })
  fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', clientX: 400, clientY: 300 })
  fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse', clientX: 400, clientY: 300 })
}

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }, { items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, frameHeight: 1000, intersecting: true })
  nav.params = new URLSearchParams('doc=doc-1')
  nav.push.mockReset()
  captured.events = []
  dropAskFrame()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
})

const view = (props: Partial<ComponentProps<typeof DocumentView>> = {}) => (
  <DocumentView placement="page" file={PLAN} projectId="proj-1" {...props} />
)
const chip = () => screen.findByTestId('document-index-chip')
const escape = () => fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
const sent = (event: string) => captured.events.filter((one) => one.event === event).map((one) => one.properties)
const ONE_DOOR = changesResponse([comparisonRow(1)], [changeRow('chg-door')])

describe('a comparison that never laid a page on the other', () => {
  it('says „not compared" on the chip, and the list never says nothing changed', async () => {
    serve({ changes: changesResponse([comparisonRow(1, { state: 'failed', reasons: [{ reason: 'not_a_drawing', side: null, count: null }] })], []) })
    render(view())

    await waitFor(async () => expect(await chip()).toHaveTextContent('not compared'))
    fireEvent.click(await chip())
    const panel = await screen.findByTestId('document-changes')
    expect(within(panel).queryByTestId('change-list-none')).toBeNull()
    expect(within(panel).getByTestId('change-list-page')).toHaveAttribute('data-word', 'failed')
  })
})

describe('the narrow view\'s one sheet', () => {
  it('keeps a draft under the change list, and Escape closes the list before it lets the draft go', async () => {
    serve()
    render(view({ placement: 'beside' }))
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)
    fireEvent.click(await screen.findByTestId('change-annotate'))
    expect(await screen.findByTestId('review-draft-region')).toBeInTheDocument()

    fireEvent.click(await chip())
    await screen.findByTestId('document-changes')
    expect(screen.getByTestId('review-card-sheet')).toHaveAttribute('hidden')

    escape()

    await waitFor(() => expect(screen.queryByTestId('document-changes')).toBeNull())
    expect(screen.getByTestId('review-draft-region')).toBeInTheDocument()
    expect(screen.getByTestId('review-card-sheet')).not.toHaveAttribute('hidden')
  })

  it('lays an open room card down when the change list takes the sheet, and a room pressed under the list takes it back', async () => {
    serve({ rooms: [read([KITCHEN])] })
    layOutPdfPages()
    render(view({ placement: 'beside', file: { ...PLAN, contentTypes: ['drawing'] } }))
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    const layer = await screen.findByTestId('plan-rooms-1', {}, { timeout: 3000 })
    vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue(SHEET as DOMRect)
    const paper = layer.parentElement?.parentElement as HTMLElement
    const pressKitchen = () => {
      fireEvent.pointerDown(paper, KITCHEN_AT)
      fireEvent.click(paper, KITCHEN_AT)
    }
    await waitFor(() => {
      pressKitchen()
      expect(screen.getByTestId('plan-room-sheet')).toBeInTheDocument()
    })

    fireEvent.click(await chip())

    await screen.findByTestId('document-changes')
    expect(screen.queryByTestId('plan-room-sheet')).toBeNull()

    pressKitchen()

    expect(await screen.findByTestId('plan-room-sheet')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('document-changes')).toBeNull())
  })

  it('lays an open pin card down when the change list takes the sheet', async () => {
    serve({ marks: [mark()] })
    render(view({ placement: 'beside' }))
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await screen.findByTestId('review-pin'))
    expect(await screen.findByTestId('review-card-sheet')).toBeInTheDocument()

    fireEvent.click(await chip())

    await screen.findByTestId('document-changes')
    expect(screen.queryByTestId('review-card-sheet')).toBeNull()
  })
})

describe('a change mark', () => {
  it('says its words on hover where the sheet is drawn too small for them', async () => {
    serve()
    render(view())
    const marks = await screen.findAllByTestId('change-mark')
    expect(within(marks[0]!).getByTestId('change-mark-label')).toHaveTextContent(/^△$/)

    await userEvent.setup().hover(marks[0]!)

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Tür 80 → 90 cm')
  })

  it('brings the row it opened into the list\'s view', async () => {
    const scrolled: Element[] = []
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function seen(this: Element, how) {
      if (typeof how === 'object' && how.block === 'nearest') scrolled.push(this)
    })
    serve()
    render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[2]!)

    const card = await screen.findByTestId('change-card')
    await waitFor(() => expect(scrolled.some((row) => row.contains(card))).toBe(true))
  })

  it('lets a drag that starts on it draw a frame, and the press that ends the drag opens nothing', async () => {
    measureSheet()
    serve()
    render(view())
    await screen.findByTestId('plan-frame-layer-1')
    const door = (await screen.findAllByTestId('change-mark'))[0]!

    dragFrom(door)
    fireEvent.click(door, { clientX: 400, clientY: 300, detail: 1 })

    expect(await screen.findByTestId('plan-frame-offer')).toBeInTheDocument()
    expect(screen.queryByTestId('change-card')).toBeNull()
  })

  it('still opens from the keyboard after a drag that began on it ended on the paper', async () => {
    measureSheet()
    serve()
    render(view())
    await screen.findByTestId('plan-frame-layer-1')
    const door = (await screen.findAllByTestId('change-mark'))[0]!
    dragFrom(door)
    await screen.findByTestId('plan-frame-offer')

    fireEvent.click(door, { detail: 0 })

    expect(await screen.findByTestId('change-card')).toBeInTheDocument()
  })

  it('opens the change an older link to its change item names', async () => {
    nav.params = new URLSearchParams('doc=doc-1&review=1&mark=item-door')
    serve({
      marks: [mark({ id: 'item-door', kind: 'change', shape: 'region', w: 0.05, h: 0.04, authorKind: 'agent' })],
      changes: changesResponse([comparisonRow(1)], [changeRow('chg-door', { annotationId: 'item-door' })]),
    })
    render(view())

    const card = await screen.findByTestId('change-card')
    expect(card.closest('li')?.querySelector('[data-testid="change-list-row"]')).toHaveTextContent('Tür 80 → 90 cm')
    expect(sent('revision_change_opened')).toEqual([{ document_id: 'doc-1', guard: 'none', from: 'link', list_from: null }])
  })
})

describe('the change card\'s next steps', () => {
  it('offers „Ask" only to someone who may chat', async () => {
    serve()
    render(view({ lifecyclePermissions: ['project:view', 'project:documents:write'] }))
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)

    expect(within(await screen.findByTestId('change-card')).queryByTestId('change-ask')).toBeNull()
  })

  it('beside a chat, „Ask" hands the chat the change\'s place instead of starting a conversation', async () => {
    useFilePreviewStore.setState({ file: PLAN, mode: 'peek', hidden: false })
    serve({ changes: ONE_DOOR })
    render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)

    fireEvent.click(within(await screen.findByTestId('change-card')).getByTestId('change-ask'))

    expect(regionOf(askFrameOn('doc-1'))).toEqual({ page: 1, x: 0.4, y: 0.3, w: 0.05, h: 0.04 })
    expect(nav.push).not.toHaveBeenCalled()
  })

  it('holds „Annotation" on a change while a draft is open and says why, so a draft being written stays where it is', async () => {
    serve()
    render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)
    fireEvent.click(await screen.findByTestId('change-annotate'))
    expect(await screen.findByTestId('review-draft-region')).toBeInTheDocument()

    fireEvent.click(await chip())
    fireEvent.click(within(await screen.findByTestId('document-changes')).getAllByTestId('change-list-row')[2]!)
    const annotate = within(await screen.findByTestId('change-card')).getByTestId('change-annotate')

    expect(annotate).toBeDisabled()
    expect(annotate).toHaveAccessibleDescription('Place or discard the open annotation first')
    fireEvent.click(annotate)
    expect(screen.getByTestId('review-draft-region')).toBeInTheDocument()
  })

  it('counts „Annotation" pressed on a change, with its guard and kind', async () => {
    serve()
    render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)
    fireEvent.click(await screen.findByTestId('change-annotate'))

    expect(sent('revision_change_annotated')).toEqual([{ document_id: 'doc-1', guard: 'none', kind: 'changed' }])
  })

  it('after „No. 7 done" keeps focus on the change\'s row and says it was marked done', async () => {
    const calls = serve({
      marks: [mark({ id: 'ann-7', number: 7, x: 0.42, y: 0.32 })],
      changes: changesResponse([comparisonRow(1)], [changeRow('chg-door')], {
        answers: [{ annotationId: 'ann-7', state: 'changed_here', placed: { page: 1, x: 0.42, y: 0.32, w: 0, h: 0 } }],
      }),
    })
    render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)
    const card = await screen.findByTestId('change-card')

    fireEvent.click(within(card).getByRole('button', { name: 'No. 7 done' }))

    await waitFor(() => expect(calls.patched).toHaveLength(1))
    await waitFor(() => expect(screen.getByTestId('change-list-status')).toHaveTextContent('No. 7 marked done'))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tür 80 → 90 cm', expanded: true }))
  })
})

describe('the change list', () => {
  it('after a whole „Undo" keeps focus in the list and says how many were taken back', async () => {
    const calls = serve({ marks: [mark({ id: 'carried-1', canUndoCarry: true, carryPlace: 'placed' })] })
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())
    const foot = await screen.findByTestId('change-list-carried')

    fireEvent.click(within(foot).getByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(calls.patched).toHaveLength(1))
    await waitFor(() => expect(screen.getByTestId('change-list-status')).toHaveTextContent('1 annotation taken back'))
    expect(document.activeElement).toBe(screen.getByTestId('document-changes'))
  })

  it('closes when the chip that opened it is pressed again', async () => {
    serve()
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())
    await screen.findByTestId('document-changes')
    expect(await chip()).toHaveAttribute('title', 'Close the changes')

    fireEvent.click(await chip())

    await waitFor(() => expect(screen.queryByTestId('document-changes')).toBeNull())
    expect(await chip()).toHaveAttribute('title', 'Show what changed')
  })

  it('keeps focus on the chip that closed it, never on the mark that opened it', async () => {
    serve()
    render(view())
    const door = (await screen.findAllByTestId('change-mark'))[0]!
    door.focus()
    fireEvent.click(door, { detail: 1 })
    await screen.findByTestId('change-card')
    const button = await chip()
    button.focus()

    fireEvent.click(button)
    await waitFor(() => expect(screen.queryByTestId('document-changes')).toBeNull())
    await act(() => new Promise((frame) => requestAnimationFrame(frame)))

    expect(document.activeElement).toBe(button)
  })

  it('closes once a newer document replaces this one, rather than standing empty', async () => {
    serve()
    const { rerender } = render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())
    await screen.findByTestId('document-changes')

    rerender(view({ file: { ...PLAN, revision: { ...EMPTY_REVISION_LINKS, supersededBy: { id: 'doc-2', filename: 'EG_C.pdf' } } } }))

    await waitFor(() => expect(screen.queryByTestId('document-changes')).toBeNull())
  })
})

describe('a link answered just before the view turns to another plan', () => {
  it('leaves the next plan its question and its marks, and still tells the file list', async () => {
    const onRevisionChanged = vi.fn()
    const readsOfA: string[] = []
    let answerA: (response: Response) => void = () => {}
    serve({
      question: QUESTION,
      route: (url, method) => {
        if (url.includes('/documents/doc-1/revision-question') && method === 'POST')
          return new Promise<Response>((resolve) => (answerA = resolve))
        if (url.includes('/documents/doc-1/review/changes')) readsOfA.push(url)
        return planB(url)
      },
    })
    const { rerender } = render(view({ onRevisionChanged }))
    fireEvent.click(within(await screen.findByTestId('revision-link-question')).getByRole('button', { name: 'Yes' }))
    rerender(view({ onRevisionChanged, file: PLAN_B }))
    await waitFor(() => expect(screen.getByTestId('revision-link-question')).toHaveTextContent('OG_Index_A.pdf'))
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    const readsBefore = readsOfA.length

    await act(async () => answerA(json(LINKED)))

    expect(onRevisionChanged).toHaveBeenCalledWith('doc-1', expect.objectContaining({ supersedes: [expect.objectContaining({ id: 'doc-older' })] }))
    expect(screen.getByTestId('revision-link-question')).toHaveTextContent('OG_Index_A.pdf')
    expect(screen.getAllByTestId('change-mark')).toHaveLength(3)
    expect(readsOfA).toHaveLength(readsBefore)
  })

  it('leaves the next plan\'s question free to answer, and a failed answer of the plan before never shows under it', async () => {
    let answerA: (response: Response) => void = () => {}
    serve({
      question: QUESTION,
      route: (url, method) =>
        url.includes('/documents/doc-1/revision-question') && method === 'POST'
          ? new Promise<Response>((resolve) => (answerA = resolve))
          : planB(url),
    })
    const { rerender } = render(view())
    fireEvent.click(within(await screen.findByTestId('revision-link-question')).getByRole('button', { name: 'Yes' }))
    rerender(view({ file: PLAN_B }))
    await waitFor(() => expect(screen.getByTestId('revision-link-question')).toHaveTextContent('OG_Index_A.pdf'))
    const lineB = screen.getByTestId('revision-link-question')

    expect(within(lineB).getByRole('button', { name: 'Yes' })).toBeEnabled()
    expect(within(lineB).getByRole('button', { name: 'No' })).toBeEnabled()

    await act(async () => answerA(json({ title: 'Server error' }, 500)))

    expect(within(lineB).queryByRole('alert')).toBeNull()
  })

  it('lets a late question read of the plan before never take the next plan\'s question', async () => {
    let questionA: ((response: Response) => void) | null = null
    serve({
      route: (url, method) =>
        url.includes('/documents/doc-1/revision-question') && method === 'GET'
          ? new Promise<Response>((resolve) => (questionA = resolve))
          : planB(url),
    })
    const { rerender } = render(view())
    await waitFor(() => expect(questionA).not.toBeNull())
    rerender(view({ file: PLAN_B }))
    await waitFor(() => expect(screen.getByTestId('revision-link-question')).toHaveTextContent('OG_Index_A.pdf'))

    await act(async () => questionA?.(json({ question: QUESTION })))

    expect(screen.getByTestId('revision-link-question')).toHaveTextContent('OG_Index_A.pdf')
  })
})

const PLAN_B = { ...PLAN, id: 'doc-2', filename: 'OG.pdf' }

function planB(url: string): Promise<Response> | null {
  if (url.includes('/documents/doc-2/revision-question')) return Promise.resolve(json({ question: QUESTION_B }))
  if (url.includes('/documents/doc-2/revisions'))
    return Promise.resolve(json({ documentId: 'doc-2', revisions: [sheet(2, 'B', true), sheet(1, 'A', false)], nextCursor: null }))
  return null
}

const QUESTION_B = {
  ...QUESTION,
  older: { id: 'doc-older-b', filename: 'OG_Index_A.pdf' },
  basis: 'title_block' as const,
  reason: 'Gleiche Plannummer',
  sheets: [{ newerId: 'doc-2', olderId: 'doc-older-b' }],
}
