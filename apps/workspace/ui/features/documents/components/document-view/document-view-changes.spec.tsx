import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import type { AnnotationView } from '@/lib/annotations/types'
import type { RevisionQuestion } from '@/lib/documents/document-wire'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import type { RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'
import { WORDS_FROM_PX } from '../../lib/revision-change-list'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'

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

const mark = (overrides: Partial<AnnotationView> = {}): AnnotationView => ({
  id: 'ann-1',
  documentId: 'doc-1',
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
  createdBy: 'user_anna',
  createdByName: 'Anna Berger',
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

const sheet = (number: number, code: string, current: boolean): SheetRevision => ({
  versionId: `ver-${number}`,
  number,
  current,
  titleBlock: { code, issuedOn: null },
  uploadedBy: 'user_lena',
  uploadedByName: 'Lena Wagner',
  uploadedAt: '2026-12-11T07:00:00.000Z',
  note: null,
  review: null,
  brought: { changes: 0, correctionsDone: 0 },
})

const json = (body: unknown, status = 200): Response => ({ ok: status < 400, status, json: async () => body }) as Response

const THREE = changesResponse(
  [comparisonRow(1), comparisonRow(2, { id: 'cmp-2' })],
  [
    changeRow('chg-door'),
    changeRow('chg-fire', {
      foundAt: 1,
      guard: 'fire_rating',
      words: 'T30 → T90',
      newerBox: { x: 0.6, y: 0.5, w: 0.05, h: 0.05 },
    }),
    changeRow('chg-wall', { comparisonId: 'cmp-2', page: 2, olderPage: 2, words: 'Wand verschoben 12 cm' }),
  ]
)

function serve({
  marks = [] as AnnotationView[],
  changes = THREE as RevisionChangesResponse,
  question = null as RevisionQuestion | null,
  canAnnotate = true,
} = {}) {
  const calls = { patched: [] as Array<{ url: string; body: unknown }>, answered: [] as unknown[], changesRead: 0 }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    if (url.includes('/review/changes')) {
      calls.changesRead += 1
      return json(changes)
    }
    if (url.includes('/revision-question')) {
      if (method === 'POST') {
        calls.answered.push(JSON.parse(String(init?.body)))
        return json({ answer: 'yes', answered: [], skipped: [] })
      }
      return json({ question })
    }
    if (url.includes('/documents/doc-1/revisions')) {
      return json({ documentId: 'doc-1', revisions: [sheet(2, 'B', true), sheet(1, 'A', false)], nextCursor: null })
    }
    if (url.includes('/annotations/') && method === 'PATCH') {
      calls.patched.push({ url, body: JSON.parse(String(init?.body)) })
      const id = url.split('/annotations/')[1]?.split(/[/?]/)[0] ?? ''
      const before = marks.find((one) => one.id === id) ?? mark({ id })
      return json({ annotation: { ...before, canUndoCarry: false, carryPlace: null, onCurrentRevision: false } })
    }
    if (url.endsWith('/annotations')) return json({ annotations: marks, canAnnotate, canMeasure: true })
    if (url.endsWith('/preview')) return json({ url: 'https://example.test/plan.pdf', contentType: 'application/pdf' })
    return json({}, 404)
  })
  return calls
}

let restoreLayout = () => {}
beforeEach(() => {
  pdf.fail = false
  pdf.pages = [{ items: [] }, { items: [] }]
  restoreLayout = installLayoutObservers({ frameWidth: FAKE_FRAME_WIDTH, intersecting: true })
  nav.params = new URLSearchParams('doc=doc-1')
  nav.push.mockReset()
  captured.events = []
})
afterEach(() => {
  restoreLayout()
  vi.restoreAllMocks()
})

const PLAN = { ...mockFile, revisionFacts: { title: 'EG', scale: '1:100', revision: 'B' } }
const view = (props: Partial<ComponentProps<typeof DocumentView>> = {}) => (
  <DocumentView placement="page" file={PLAN} projectId="proj-1" {...props} />
)
const chip = () => screen.findByTestId('document-index-chip')
const escape = () => fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
const opened = () => captured.events.filter((one) => one.event === 'revision_change_opened').map((one) => one.properties)

describe('the index chip', () => {
  it('names the sheet, its scale and Index, and on the newest Fassung how many changes it brought', async () => {
    serve()
    render(view())

    await waitFor(async () => expect(await chip()).toHaveTextContent('EG · S 1:100 · Index B·3 changes'))
    expect(await chip()).toHaveAttribute('data-state', 'compared')
  })

  it('opens the change list in words, page by page, and pressing one opens its card and counts the opening', async () => {
    serve()
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())

    const panel = await screen.findByTestId('document-changes')
    expect(within(panel).getByText('New in Index B')).toBeInTheDocument()
    expect(within(panel).getByText('compared with Index A')).toBeInTheDocument()
    const pages = within(panel).getAllByTestId('change-list-page')
    expect(pages.map((page) => page.dataset.page)).toEqual(['1', '2'])
    expect(within(pages[0]!).getAllByTestId('change-list-row').map((row) => row.textContent)).toEqual([
      'Tür 80 → 90 cm',
      'T30 → T90Fire safety',
    ])
    expect(within(pages[1]!).getByTestId('change-list-row')).toHaveTextContent('Wand verschoben 12 cm')

    fireEvent.click(within(pages[1]!).getByTestId('change-list-row'))
    expect(await within(panel).findByTestId('change-card')).toBeInTheDocument()
    expect(opened()).toEqual([{ document_id: 'doc-1', guard: 'none', from: 'list', list_from: 'chip' }])
  })
})

describe('the change marks', () => {
  it('lays a patch over each change, red only for a Brandschutz change, and draws the earlier ink once one is pressed', async () => {
    serve()
    render(view())
    const marks = await screen.findAllByTestId('change-mark')
    expect(marks.map((one) => one.getAttribute('aria-label'))).toEqual(['Tür 80 → 90 cm', 'Fire safety: T30 → T90', 'Wand verschoben 12 cm'])
    expect(marks.map((one) => one.dataset.guard ?? null)).toEqual([null, 'fire_rating', null])
    expect(screen.queryByTestId('change-ink-before')).toBeNull()

    fireEvent.click(marks[1]!)

    expect(await screen.findByTestId('change-ink-before')).toBeInTheDocument()
    expect(marks[1]).toHaveAttribute('aria-current', 'true')
    expect(await screen.findByTestId('document-changes')).toBeInTheDocument()
    expect(opened()).toEqual([{ document_id: 'doc-1', guard: 'fire_rating', from: 'mark', list_from: null }])
  })

  it('says „△" on a sheet drawn narrower than the words need', async () => {
    serve()
    render(view())
    const labels = await screen.findAllByTestId('change-mark-label')
    expect(labels.map((one) => one.textContent)).toEqual(['△', '△', '△'])
  })

  it('says its words once the sheet is drawn wide enough for them', async () => {
    restoreLayout()
    restoreLayout = installLayoutObservers({ frameWidth: WORDS_FROM_PX, intersecting: true })
    serve()
    render(view())
    await waitFor(() =>
      expect(screen.getAllByTestId('change-mark-label').map((one) => one.textContent)).toEqual([
        '△ Tür 80 → 90 cm',
        '△ T30 → T90',
        '△ Wand verschoben 12 cm',
      ])
    )
  })

  it('stays inert while a tool is in hand', async () => {
    serve()
    render(view())
    await screen.findAllByTestId('change-mark')
    fireEvent.click(await screen.findByTestId('plan-tool-measure'))

    for (const layer of screen.getAllByTestId('change-marks')) expect(layer).toHaveAttribute('data-inert', 'true')
    for (const one of screen.getAllByTestId('change-mark')) expect(one).toHaveAttribute('tabindex', '-1')
  })

  it('stays inert while a link hands over the area to draw', async () => {
    nav.params = new URLSearchParams('doc=doc-1&review=1&tool=region')
    serve()
    render(view())
    await screen.findAllByTestId('change-mark')

    await waitFor(() => {
      for (const layer of screen.getAllByTestId('change-marks')) expect(layer).toHaveAttribute('data-inert', 'true')
    })
  })

  it('shows none on a page redrawn past the share a change can be told on, and says how much changed', async () => {
    serve({
      changes: changesResponse(
        [comparisonRow(1), comparisonRow(2, { id: 'cmp-2', state: 'failed', reasons: [{ reason: 'too_different', side: null, count: 37 }] })],
        [changeRow('chg-door')]
      ),
    })
    render(view())

    expect(await screen.findByTestId('change-redrawn')).toHaveTextContent(
      '37 % of the sheet changed: too much to tell a change from a new drawing.'
    )
    const layers = await screen.findAllByTestId('change-marks')
    expect(layers.map((layer) => layer.dataset.page)).toEqual(['1'])
  })

  it('leaves the old change items off the plan: the marks show what the Fassung changed', async () => {
    serve({ marks: [mark({ id: 'item-change', kind: 'change', shape: 'region', w: 0.1, h: 0.1, authorKind: 'agent' })] })
    render(view())
    await screen.findAllByTestId('change-mark')

    expect(document.querySelector('[data-annotation-id="item-change"]')).toBeNull()
  })
})

describe('stepping back and the one panel', () => {
  it('steps back from an open card to the list, and from the list to the plan', async () => {
    serve()
    render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)
    expect(await screen.findByTestId('change-card')).toBeInTheDocument()

    escape()
    expect(screen.queryByTestId('change-card')).toBeNull()
    expect(screen.getByTestId('document-changes')).toBeInTheDocument()

    escape()
    expect(screen.queryByTestId('document-changes')).toBeNull()
  })

  it('lays the tool down before it closes an open card', async () => {
    serve()
    render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)
    await screen.findByTestId('change-card')
    fireEvent.click(screen.getByTestId('plan-tool-measure'))

    escape()
    expect(screen.getByTestId('plan-tool-measure')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('change-card')).toBeInTheDocument()
  })

  it('opens the list from Details in its place, and Details again closes the list', async () => {
    serve()
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    openDetails()
    fireEvent.click(within(await screen.findByTestId('document-changes-row')).getByRole('button'))

    expect(await screen.findByTestId('document-changes')).toBeInTheDocument()
    expect(screen.queryByTestId('document-details')).toBeNull()

    openDetails()
    expect(await screen.findByTestId('document-details')).toBeInTheDocument()
    expect(screen.queryByTestId('document-changes')).toBeNull()
  })

  it('gives focus back to the chip once the list closes', async () => {
    serve()
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    const button = await chip()
    button.focus()
    fireEvent.click(button)
    await screen.findByTestId('document-changes')

    escape()

    await waitFor(() => expect(document.activeElement).toBe(button))
  })

  it('gives the narrow view\'s one sheet to a pin pressed under the change list', async () => {
    serve({ marks: [mark()] })
    render(view({ placement: 'beside' }))
    expect(screen.getByTestId('document-view')).toHaveAttribute('data-width', 'narrow')
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())
    await screen.findByTestId('document-changes')

    fireEvent.click(await screen.findByTestId('review-pin'))

    expect(await screen.findByTestId('review-card-sheet')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('document-changes')).toBeNull())
  })
})

describe('the change card', () => {
  it('offers „Annotation" only to someone who may annotate', async () => {
    serve()
    const { unmount } = render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)
    expect(within(await screen.findByTestId('change-card')).getByTestId('change-annotate')).toBeInTheDocument()
    unmount()

    serve({ canAnnotate: false })
    render(view())
    fireEvent.click((await screen.findAllByTestId('change-mark'))[0]!)
    const card = await screen.findByTestId('change-card')
    expect(within(card).queryByTestId('change-annotate')).toBeNull()
    expect(within(card).getByRole('button', { name: 'Ask' })).toBeInTheDocument()
  })
})

describe('the file list\'s count', () => {
  it('still counts the open change items the plan leaves off', async () => {
    const onMarksChanged = vi.fn()
    serve({
      marks: [
        mark({ id: 'own' }),
        mark({ id: 'item-change', number: 2, kind: 'change', shape: 'region', w: 0.1, h: 0.1 }),
      ],
    })
    render(view({ onMarksChanged }))

    await waitFor(() => expect(onMarksChanged).toHaveBeenLastCalledWith('doc-1', expect.objectContaining({ open: 2 })))
  })
})

describe('Anmerkungen carried on arrival', () => {
  it('says how many arrived and takes them back through the undo route', async () => {
    const calls = serve({ marks: [mark({ id: 'carried-1', canUndoCarry: true, carryPlace: 'placed' }), mark({ id: 'own', number: 2 })] })
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())
    const foot = await screen.findByTestId('change-list-carried')
    expect(foot).toHaveTextContent('1 open annotation carried over from Index A')

    expect(within(foot).queryByTestId('change-list-carried-places')).toBeNull()

    fireEvent.click(within(foot).getByRole('button', { name: 'Undo' }))

    await waitFor(() => expect(calls.patched).toHaveLength(1))
    expect(calls.patched[0]!.url).toContain('/documents/doc-1/annotations/carried-1')
    expect(calls.patched[0]!.body).toEqual({ undoCarry: true })
  })

  it('names each carried Anmerkung whose place was not checked again on the new sheet', async () => {
    serve({
      marks: [
        mark({ id: 'c-4', number: 4, canUndoCarry: true, carryPlace: 'unchecked' }),
        mark({ id: 'c-5', number: 5, canUndoCarry: true, carryPlace: 'sheet_gone' }),
        mark({ id: 'c-6', number: 6, canUndoCarry: true, carryPlace: 'placed' }),
      ],
    })
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())
    const foot = await screen.findByTestId('change-list-carried')

    expect(foot).toHaveTextContent('3 open annotations carried over from Index A')
    expect(within(foot).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'No. 4 · Place not checked',
      'No. 5 · Sheet gone · place not checked',
    ])
  })
})

describe('the link question on the plan', () => {
  it('asks whether this is a new Fassung of an earlier sheet, and „Yes" links it and reads the comparison again', async () => {
    const calls = serve({
      question: { older: { id: 'doc-older', filename: 'EG_Index_A.pdf' }, basis: 'title_block', reason: 'Gleiche Plannummer', sheets: [{ newerId: 'doc-1', olderId: 'doc-older' }] },
    })
    render(view())
    const line = await screen.findByTestId('revision-link-question')
    expect(line).toHaveTextContent('New revision of EG_Index_A.pdf?')
    await waitFor(() => expect(calls.changesRead).toBeGreaterThan(0))
    const reads = calls.changesRead

    fireEvent.click(within(line).getByRole('button', { name: 'Yes' }))

    await waitFor(() => expect(screen.queryByTestId('revision-link-question')).toBeNull())
    expect(calls.answered).toEqual([{ older: 'doc-older', answer: 'yes' }])
    await waitFor(() => expect(calls.changesRead).toBeGreaterThan(reads))
  })

  it('takes the chip\'s corner on a narrow view while it asks', async () => {
    serve({ question: QUESTION })
    render(view({ placement: 'beside' }))

    await screen.findByTestId('revision-link-question')
    expect(screen.getByTestId('document-view')).toHaveAttribute('data-width', 'narrow')
    expect(screen.queryByTestId('document-index-chip')).toBeNull()
  })

  it('after „Yes" says on the chip that it compares, and tells the file list the sheet is linked', async () => {
    const onRevisionChanged = vi.fn()
    serve({ question: QUESTION, changes: changesResponse([], []) })
    render(view({ onRevisionChanged }))

    fireEvent.click(within(await screen.findByTestId('revision-link-question')).getByRole('button', { name: 'Yes' }))

    await waitFor(async () => expect(await chip()).toHaveAttribute('data-state', 'pending'))
    expect(await chip()).toHaveTextContent('comparing …')
    expect(onRevisionChanged).toHaveBeenCalledWith(
      'doc-1',
      expect.objectContaining({ suggestion: null, supersedes: [expect.objectContaining({ id: 'doc-older' })] })
    )
  })
})

const QUESTION: RevisionQuestion = {
  older: { id: 'doc-older', filename: 'EG_Index_A.pdf' },
  basis: 'title_block',
  reason: 'Gleiche Plannummer',
  sheets: [{ newerId: 'doc-1', olderId: 'doc-older' }],
}
