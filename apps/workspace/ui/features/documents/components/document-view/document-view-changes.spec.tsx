import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { FAKE_FRAME_WIDTH, fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { WORDS_FROM_PX } from '../../lib/revision-change-list'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import { DocumentView } from './document-view'
import { EMPTY_REVISION_LINKS } from '@/lib/documents/revision-links'
import { json, mark, PLAN, QUESTION, serve } from './document-view-changes.fixtures'
import { openDetails } from './document-view.fixtures'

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

    await waitFor(async () => expect(await chip()).toHaveTextContent('EG·Scale 1:100·Index B·3 changes'))
    expect(await chip()).toHaveAttribute('data-state', 'compared')
  })

  it('says on the plan and in the change list that the file name says another index than the title block', async () => {
    serve()
    render(view({ file: { ...PLAN, revisionFacts: { ...PLAN.revisionFacts, fileNameSaysIndex: 'A' } } }))
    expect(await screen.findByRole('note')).toHaveTextContent('File name says A, title block B')

    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())

    expect(within(await screen.findByTestId('document-changes')).getByRole('note')).toHaveTextContent('File name says A, title block B')
  })

  it('opens the change list in words, page by page, and pressing one opens its card and counts the opening', async () => {
    serve()
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())

    const panel = await screen.findByTestId('document-changes')
    expect(within(panel).getByText('Index B · 3 changes')).toBeInTheDocument()
    expect(within(panel).getByText('compared with Index A')).toBeInTheDocument()
    const pages = within(panel).getAllByTestId('change-list-page')
    expect(pages.map((page) => page.dataset.page)).toEqual(['1', '2'])
    expect(within(pages[0]!).getAllByTestId('change-list-row').map((row) => row.textContent)).toEqual([
      '△Tür 80 → 90 cm',
      '△T30 → T90Fire safety',
    ])
    expect(within(pages[1]!).getByTestId('change-list-row')).toHaveTextContent('Wand verschoben 12 cm')
    expect(within(panel).queryByTestId('change-list-by-rule')).toBeNull()
    expect(pages.map((page) => page.querySelector('h4')?.textContent)).toEqual(['Page 1', 'Page 2'])

    const wall = within(pages[1]!).getByTestId('change-list-row')
    expect(wall.querySelector('svg')).not.toHaveClass('rotate-90')
    fireEvent.click(wall)
    expect(await within(panel).findByTestId('change-card')).toBeInTheDocument()
    expect(wall.querySelector('svg')).toHaveClass('rotate-90')
    expect(opened()).toEqual([{ document_id: 'doc-1', guard: 'none', from: 'list', list_from: 'chip' }])
  })

  it('says under each row the model step left out that it was named from the drawing alone, with no page heading on a one-page plan', async () => {
    serve({
      changes: changesResponse(
        [comparisonRow(1)],
        [
          changeRow('chg-door'),
          changeRow('chg-lines', { foundAt: 1, kind: 'added', words: 'Linien neu', figures: [] }),
          changeRow('chg-hatch', { foundAt: 2, kind: 'removed', words: 'Schraffur entfallen', figures: [] }),
        ]
      ),
    })
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    fireEvent.click(await chip())

    const panel = await screen.findByTestId('document-changes')
    const rows = within(panel).getAllByTestId('change-list-row')
    expect(rows.map((row) => within(row).queryByTestId('change-list-by-rule')?.textContent ?? null)).toEqual([
      null,
      'named from the drawing alone',
      'named from the drawing alone',
    ])
    expect(within(panel).getByTestId('change-list-page').querySelector('h4')).toBeNull()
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
    for (const label of screen.getAllByTestId('change-mark-label')) expect(label).not.toHaveAttribute('data-short')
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

  it('opens the list from Details in its place, from one row in the chip\'s words, and Details again closes the list', async () => {
    serve()
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    openDetails()
    const row = await screen.findByTestId('document-changes-row')
    expect(row.tagName).toBe('BUTTON')
    expect(row).toHaveTextContent('△Index B · 3 changes')
    expect(row.querySelector('.truncate')).toBeNull()
    fireEvent.click(row)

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
  it('counts no change item as an open Anmerkung: the change list says what the Fassung changed', async () => {
    const onMarksChanged = vi.fn()
    serve({
      marks: [
        mark({ id: 'own' }),
        mark({ id: 'item-change', number: 1_000_001, kind: 'change', shape: 'region', w: 0.1, h: 0.1 }),
      ],
    })
    render(view({ onMarksChanged }))

    await waitFor(() => expect(onMarksChanged).toHaveBeenLastCalledWith('doc-1', expect.objectContaining({ open: 1 })))
  })
})

describe('the inbox row about a new Fassung', () => {
  it('opens the view with the change list, once, and counts where it came from', async () => {
    nav.params = new URLSearchParams('doc=doc-1&review=1&changes=1')
    serve()
    const { rerender } = render(view())

    const panel = await screen.findByTestId('document-changes')
    expect(within(panel).getByText('Index B · 3 changes')).toBeInTheDocument()
    fireEvent.click(within(panel).getAllByTestId('change-list-row')[0]!)
    await within(panel).findByTestId('change-card')
    expect(opened()).toEqual([{ document_id: 'doc-1', guard: 'none', from: 'list', list_from: 'inbox' }])

    escape()
    escape()
    await waitFor(() => expect(screen.queryByTestId('document-changes')).not.toBeInTheDocument())
    rerender(view())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByTestId('document-changes')).not.toBeInTheDocument()
  })

  it('reads the person’s inbox rows about this Fassung once it is opened', async () => {
    const reads: unknown[] = []
    serve({
      route: (url, method, body) => {
        if (!url.endsWith('/api/inbox/read') || method !== 'POST') return null
        reads.push(JSON.parse(body ?? 'null'))
        return Promise.resolve(json({ affected: 1, pending: 0 }))
      },
    })
    render(view())

    await waitFor(() => expect(reads).toContainEqual({ resourceType: 'document', resourceId: 'doc-1', revisionOpened: true }))
  })

  it('reads them only while the view is on screen, and again when a parked preview comes back beside the chat', async () => {
    const reads: unknown[] = []
    serve({
      route: (url, method, body) => {
        if (!url.endsWith('/api/inbox/read') || method !== 'POST') return null
        reads.push(JSON.parse(body ?? 'null'))
        return Promise.resolve(json({ affected: 1, pending: 0 }))
      },
    })
    const { rerender } = render(view({ visible: false }))
    await chip()
    expect(reads).toEqual([])

    rerender(view({ visible: true }))
    await waitFor(() => expect(reads).toEqual([{ resourceType: 'document', resourceId: 'doc-1', revisionOpened: true }]))

    rerender(view({ visible: false }))
    rerender(view({ visible: true }))
    await waitFor(() => expect(reads).toHaveLength(2))
  })

  it('opens no list for a link to another document', async () => {
    nav.params = new URLSearchParams('doc=doc-9&review=1&changes=1')
    serve()
    render(view())

    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    expect(screen.queryByTestId('document-changes')).not.toBeInTheDocument()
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
      question: QUESTION,
    })
    render(view())
    const line = await screen.findByTestId('revision-link-question')
    expect(line).toHaveTextContent('New revision of “EG_Index_A.pdf”?')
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
    expect(onRevisionChanged).toHaveBeenCalledWith('doc-older', expect.objectContaining({ supersededBy: expect.objectContaining({ id: 'doc-1' }) }))
  })

  it('names the plan on the screen beside the newest where an older one is open, instead of the chip', async () => {
    const onOpenDocument = vi.fn()
    serve({
      question: {
        ...QUESTION,
        series: [{ number: '201', title: null, count: 3, newest: { id: 'doc-c', filename: 'c.pdf', index: 'C' } }],
        sheets: [
          { newerId: 'doc-c', olderId: 'doc-1' },
          { newerId: 'doc-1', olderId: 'doc-older' },
        ],
      },
    })
    const newest = { id: 'doc-c', filename: 'c.pdf', index: 'C', standing: 'open' as const, steps: 1 }
    render(view({ file: { ...PLAN, revisionFacts: { revision: 'B' }, revision: { ...EMPTY_REVISION_LINKS, newest } }, onOpenDocument }))

    const line = await screen.findByTestId('revision-link-question')
    expect(line).toHaveTextContent('There is a newer revision: Index C. This is Index B, one of 3 revisions of sheet 201. Is that right?')
    expect(screen.queryByTestId('document-index-chip')).toBeNull()
    fireEvent.click(within(line).getByRole('button', { name: 'Open Index C' }))
    expect(onOpenDocument).toHaveBeenCalledWith('doc-c')
  })

  it('asks which one is newer where what was read clashes, and says what', async () => {
    const calls = serve({ question: { ...QUESTION, doubts: ['title', 'order'], reversible: true } })
    render(view())
    const line = await screen.findByTestId('revision-link-question')
    expect(line).toHaveTextContent('The same plan as “EG_Index_A.pdf”? The drawing titles differ. Which one is newer could not be read.')
    fireEvent.click(within(line).getByRole('button', { name: 'The other is newer' }))
    await waitFor(() => expect(calls.answered).toEqual([{ older: 'doc-older', answer: 'reversed' }]))
  })

  it('reads the question again when „Yes" linked nothing of this sheet, and neither waits for a comparison nor tells the file list', async () => {
    const onRevisionChanged = vi.fn()
    const calls = serve({ question: QUESTION, answer: { answer: 'yes', answered: [], skipped: [], revisions: [] } })
    render(view({ onRevisionChanged }))
    await waitFor(async () => expect(await chip()).toHaveTextContent('3 changes'))
    const line = await screen.findByTestId('revision-link-question')
    const reads = calls.questionReads

    fireEvent.click(within(line).getByRole('button', { name: 'Yes' }))

    await waitFor(() => expect(calls.questionReads).toBeGreaterThan(reads))
    expect(screen.getByTestId('revision-link-question')).toBeInTheDocument()
    expect(await chip()).toHaveAttribute('data-state', 'compared')
    expect(onRevisionChanged).not.toHaveBeenCalled()
  })
})

describe('what the plan says while a new Fassung is read and compared', () => {
  const BROKE = comparisonRow(1, { state: 'failed', reasons: [{ reason: 'interrupted', side: null, count: null }] })
  const SAME_INDEX = { box: { x: 0.8, y: 0.85, w: 0.18, h: 0.12 }, index: { before: 'B', after: 'B' }, lines: [] }

  it('asks whether it is a new Fassung once its reading ends, however it ends', async () => {
    for (const status of ['completed', 'failed'] as const) {
      const calls = serve({ question: null })
      const { rerender, unmount } = render(view({ file: { ...PLAN, status: 'processing' } }))
      await waitFor(() => expect(calls.questionReads).toBe(1))
      rerender(view({ file: { ...PLAN, status } }))
      await waitFor(() => expect(calls.questionReads).toBe(2))
      unmount()
    }
  })

  it('says that it is read and then compared', async () => {
    serve({ changes: changesResponse([], [], { status: 'reading' }) })
    render(view({ file: { ...PLAN, status: 'processing' } }))
    await waitFor(async () => expect(await chip()).toHaveTextContent('being read, then compared …'))
  })

  it('promises no comparison on a first upload, nor after its reading failed', async () => {
    serve({ changes: changesResponse([], [], { status: 'none' }) })
    const first = render(view())
    await waitFor(async () => expect(await chip()).toHaveAttribute('data-state', 'none'))
    expect(await chip()).not.toHaveTextContent(/compar/)
    first.unmount()

    serve({ changes: changesResponse([], [], { status: 'reading' }) })
    render(view({ file: { ...PLAN, status: 'failed' } }))
    await waitFor(async () => expect(await chip()).toHaveTextContent('not compared'))
  })

  it('says that nothing changed, and never when a page is missing from the comparison', async () => {
    serve({ changes: changesResponse([comparisonRow(1, { declared: SAME_INDEX })], []) })
    const whole = render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('no change against Index B'))
    whole.unmount()

    serve({ changes: changesResponse([comparisonRow(1, { declared: SAME_INDEX }), { ...BROKE, id: 'cmp-2', page: 2 }], []) })
    const part = render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('no change found, not everything compared'))
    part.unmount()

    serve({ changes: changesResponse([comparisonRow(1, { declared: SAME_INDEX })], [], { pagesCut: true }) })
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('no change found, not everything compared'))
  })

  it('says that a comparison failed, and asks for it again from the list', async () => {
    const asked: string[] = []
    serve({
      changes: changesResponse([BROKE], []),
      route: (url, method) => {
        if (!url.endsWith('/review/changes/again') || method !== 'POST') return null
        asked.push(url)
        return Promise.resolve(json({ queued: true }, 202))
      },
    })
    render(view())
    await waitFor(async () => expect(await chip()).toHaveTextContent('comparison failed'))
    fireEvent.click(await chip())
    fireEvent.click(await screen.findByRole('button', { name: 'Compare again' }))
    await waitFor(() => expect(asked).toHaveLength(1))
  })
})
