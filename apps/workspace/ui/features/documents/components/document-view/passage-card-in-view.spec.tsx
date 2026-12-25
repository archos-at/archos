import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import type { AnnotationView } from '@/lib/annotations/types'
import type { PageView } from '@/lib/pages/page-wire'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'
import { json, mark } from './document-view-marks.fixtures'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const ID = '00000000-0000-4000-8000-000000000010'
const NOTES = { ...mockFile, id: ID, filename: 'Baubeschreibung.md', displayName: null, contentType: 'text/markdown', authoredBy: 'user' as const }
const HEIGHT = 'Die Raumhöhe beträgt 2,50 m im Erdgeschoss.'
const LINE = { top: 600, height: 20 }
const WINDOW = 768

const page: PageView = {
  id: ID,
  title: 'Baubeschreibung',
  icon: null,
  filename: 'Baubeschreibung.md',
  scope: 'project',
  projectId: 'proj-1',
  folderId: null,
  markdown: HEIGHT,
  contentHash: 'hash-1',
  standing: 'settled',
  draftVersionId: null,
  agentEdit: null,
  mayEdit: true,
  held: [],
  editedAt: null,
  editedBy: null,
  parent: null,
  siblings: [],
  children: [],
  links: [],
  linksCut: false,
  linkedFrom: [],
}
const onWords = (exact: string, overrides: Partial<AnnotationView> = {}) => mark({ documentId: ID, anchor: 'passage', passage: { exact, prefix: '', suffix: '' }, ...overrides })

const grown: { readonly at: Element; readonly tell: () => void }[] = []
class DrivenResizeObserver {
  constructor(private readonly tell: () => void) {}
  observe = (at: Element): void => void grown.push({ at, tell: this.tell })
  unobserve = (): void => {}
  disconnect = (): void => void grown.splice(0, grown.length, ...grown.filter(({ tell }) => tell !== this.tell))
}

const card = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-review-card]')?.parentElement ?? null
const size = { height: 200, top: 0 }
const tops = new Set<string>()
const brought = vi.fn()

const grow = (height: number): void =>
  act(() => {
    size.height = height
    for (const { at, tell } of [...grown]) if (at === card()) tell()
  })

function serve(marks: AnnotationView[], isPage: boolean): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.endsWith('/page')) return isPage ? json({ page }) : json({ error: 'This document is not a page' }, 404)
    if (url.endsWith('/text')) return json({ text: HEIGHT })
    if (url.endsWith('/annotations') && init?.method === 'POST') {
      const { body, passage } = JSON.parse(String(init.body))
      return json({ annotation: onWords(passage.exact, { id: 'ann-new', number: 9, body }) })
    }
    if (url.endsWith('/annotations')) return json({ annotations: marks, canAnnotate: true })
    return json({}, 404)
  })
}

beforeEach(() => {
  size.height = 200
  size.top = 0
  tops.clear()
  brought.mockClear()
  vi.stubGlobal('ResizeObserver', DrivenResizeObserver)
  vi.stubGlobal('innerHeight', WINDOW)
  HTMLElement.prototype.scrollIntoView = brought
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this === card() ? size.height : 0
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const shown = card()
    if (shown) tops.add(shown.style.top)
    if (this === shown) return new DOMRect(0, size.top, 448, size.height)
    return this.matches('p') && this.textContent?.includes('Raumhöhe') ? new DOMRect(100, LINE.top, 300, LINE.height) : new DOMRect(0, 0, 900, 0)
  })
  const line = new DOMRect(100, LINE.top, 300, LINE.height)
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(line)
  vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([line] as unknown as DOMRectList)
})

afterEach(() => {
  document.getSelection()?.removeAllRanges()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false, viewerTarget: null })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe.each([
  ['a page', true],
  ['a text file', false],
])('the thread on words of %s', (_name, isPage) => {
  const openThread = async (): Promise<void> => {
    serve([onWords('2,50 m', { id: 'ann-7', number: 7, body: 'Gilt das auch im Keller?' })], isPage)
    render(<DocumentView placement="page" file={NOTES} projectId="proj-1" />)
    await userEvent.setup().click(await screen.findByTestId('passage-mark-7'))
    await screen.findByTestId('review-thread')
    await waitFor(() => expect(brought).toHaveBeenCalled())
    brought.mockClear()
  }

  it('keeps its reply field in the window while the answers above it grow', async () => {
    await openThread()
    size.top = WINDOW - 200
    grow(280)
    expect(brought).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })
  })

  it('leaves whoever has scrolled on where they read', async () => {
    await openThread()
    size.top = WINDOW + 400
    grow(280)
    expect(brought).not.toHaveBeenCalled()
  })

  it('comes back into view when it is chosen again in the details', async () => {
    await openThread()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('document-view-details-toggle'))
    await user.click(await screen.findByTestId('annotations-summary-row'))
    await waitFor(() => expect(brought).toHaveBeenCalled())
    expect(screen.getByTestId('review-thread')).toBeInTheDocument()
  })
})

describe('the draft on words of a page', () => {
  const place = `${LINE.top + LINE.height + 8}px`

  const startDraft = async (user: UserEvent): Promise<HTMLElement> => {
    serve([], true)
    render(<DocumentView placement="page" file={NOTES} projectId="proj-1" />)
    const text = await screen.findByText(HEIGHT)
    await act(async () => {
      text.closest<HTMLElement>('.ProseMirror')?.focus()
      const range = document.createRange()
      range.setStart(text.firstChild!, 21)
      range.setEnd(text.firstChild!, 27)
      document.getSelection()!.removeAllRanges()
      document.getSelection()!.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    await user.click(await screen.findByTestId('page-annotate'))
    return screen.findByTestId('review-draft')
  }

  it('takes the keyboard without scrolling the page to where it is not yet', async () => {
    const scrolledTo: (string | undefined)[] = []
    const focus = HTMLTextAreaElement.prototype.focus
    vi.spyOn(HTMLTextAreaElement.prototype, 'focus').mockImplementation(function (this: HTMLTextAreaElement, options) {
      if (this.dataset.testid === 'review-draft-body' && !options?.preventScroll) scrolledTo.push(card()?.style.top)
      focus.call(this, options)
    })
    const draft = await startDraft(userEvent.setup())
    await waitFor(() => expect(card()?.style.top).toBe(place))
    expect(within(draft).getByTestId('review-draft-body')).toHaveFocus()
    expect(scrolledTo).toEqual([])
    expect(brought).toHaveBeenCalledWith({ block: 'nearest' })
  })

  it('becomes the thread without leaving its place', async () => {
    const user = userEvent.setup()
    const draft = await startDraft(user)
    await waitFor(() => expect(card()?.style.top).toBe(place))
    tops.clear()
    await user.type(within(draft).getByTestId('review-draft-body'), 'Nachweis fehlt{Enter}')
    await screen.findByTestId('review-thread')
    await waitFor(() => expect(screen.getByTestId('passage-mark-9')).toBeInTheDocument())
    expect([...tops]).toEqual([place])
  })
})
