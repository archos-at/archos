import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { revisionCompareCardSchema } from '@/shared/cards/generated'
import { RevisionCompareCard, changeRegions, olderRegions, rankedChanges, sidePlace } from './RevisionCompareCard'

const state = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(state))
const compare = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('@/features/documents/components/revision-compare', async (actual) => ({
  ...(await actual<object>()),
  useRevisionCompare: () => ({ openRevisionCompare: compare.open, closeRevisionCompare: vi.fn(), compareElement: null }),
}))

const OLDER = '00000000-0000-4000-8000-0000000000d1'
const NEWER = '00000000-0000-4000-8000-0000000000d2'
const card = revisionCompareCardSchema.parse({
  older_id: OLDER,
  newer_id: NEWER,
  page: 2,
  changes: [
    { region: [0.6, 0.1, 0.2, 0.1], label: 'Plankopf: Index B statt A' },
    { region: [0.1, 0.5, 0.3, 0.2], label: 'Laufbreite 1,10 m statt 1,00 m' },
  ],
  summary: ['Plankopf: Index B statt A', 'Treppe breiter'],
})

let restore: () => void = () => undefined
beforeEach(() => {
  state.fail = false
  state.pages = [{ items: [] }, { items: [] }, { items: [] }]
})
afterEach(() => restore())

const props = { olderId: card.older_id, newerId: card.newer_id, page: card.page, changes: card.changes, summary: card.summary }

describe('RevisionCompareCard', () => {
  test('shows an older and a newer side, the page, and each boxed change', () => {
    render(<RevisionCompareCard {...props} />)
    const sides = screen.getAllByTestId('revision-compare-side')
    expect(sides.map((side) => side.getAttribute('data-side'))).toEqual(['older', 'newer'])
    expect(sides[0]).toHaveTextContent('Older Fassung')
    expect(sides[1]).toHaveTextContent('Newer Fassung')
    expect(screen.getByTestId('revision-compare-title')).toHaveTextContent('Page 2')
    const lines = within(screen.getByTestId('revision-compare-summary')).getAllByRole('listitem')
    expect(lines.map((line) => line.textContent)).toEqual(['Plankopf: Index B statt A', 'Laufbreite 1,10 m statt 1,00 m'])
  })

  test('leads with the change that matters and folds the minor ones into one quiet line', () => {
    const changes = [
      { region: [0.6, 0.1, 0.2, 0.1], label: 'Plankopf: Index B statt A', triage: { kind: 'sheet', sure: 0.9, matters: 0.1 } },
      { region: [0.1, 0.5, 0.3, 0.2], label: 'Laufbreite 1,10 m statt 1,00 m', triage: { kind: 'dimension', sure: 0.9, matters: 0.9 } },
      { region: [0.1, 0.1, 0.1, 0.1], label: 'Neue Tür' },
    ] as const
    const parsed = revisionCompareCardSchema.parse({ ...card, changes }).changes
    render(<RevisionCompareCard {...props} changes={parsed} />)
    const lines = within(screen.getByTestId('revision-compare-summary')).getAllByRole('listitem')
    expect(lines.map((line) => line.textContent)).toEqual(['Neue Tür', 'Laufbreite 1,10 m statt 1,00 m'])
    expect(screen.getByTestId('revision-compare-minor')).toHaveTextContent('and 1 minor change')
  })

  test('lists minor changes rather than fold them all away', () => {
    const minor = revisionCompareCardSchema.parse({
      ...card,
      changes: [{ region: [0.6, 0.1, 0.2, 0.1], label: 'Plankopf', triage: { kind: 'sheet', sure: 0.9, matters: 0.1 } }],
    }).changes
    expect(rankedChanges(minor)).toEqual({ shown: minor, folded: 0 })
  })

  test('the whole card opens both Fassungen in the comparison, at its page, with its changes', async () => {
    const user = userEvent.setup()
    compare.open.mockReset()
    render(<RevisionCompareCard {...props} olderName="Grundriss_A.pdf" newerName="Grundriss_B.pdf" />)
    expect(screen.getByTestId('revision-compare-title')).toHaveTextContent('Grundriss, page 2')
    expect(screen.queryByTestId('page-place-button')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Grundriss, page 2: open in the comparison' }))

    expect(compare.open).toHaveBeenCalledWith(
      { id: OLDER, filename: 'Grundriss_A.pdf' },
      { id: NEWER, filename: 'Grundriss_B.pdf' },
      [
        { page: 2, x: 0.6, y: 0.1, w: 0.2, h: 0.1, label: 'Plankopf: Index B statt A' },
        { page: 2, x: 0.1, y: 0.5, w: 0.3, h: 0.2, label: 'Laufbreite 1,10 m statt 1,00 m' },
      ],
      { page: 2 },
    )
  })

  test('labels each side with its file name when the comparison named it, and with its role otherwise', () => {
    const { rerender } = render(<RevisionCompareCard {...props} olderName="Grundriss_A.pdf" newerName="Grundriss_B.pdf" />)
    const sides = screen.getAllByTestId('revision-compare-side')
    expect(sides[0]).toHaveTextContent('Grundriss_A.pdf')
    expect(sides[1]).toHaveTextContent('Grundriss_B.pdf')
    expect(sides[0]).not.toHaveTextContent('Older Fassung')

    rerender(<RevisionCompareCard {...props} olderName="Grundriss_A.pdf" />)
    const mixed = screen.getAllByTestId('revision-compare-side')
    expect(mixed[0]).toHaveTextContent('Grundriss_A.pdf')
    expect(mixed[1]).toHaveTextContent('Newer Fassung')
    expect(screen.getByRole('button', { name: 'Grundriss_A.pdf, page 2: open with the changes' })).toBeInTheDocument()
  })

  test('a change is a corner pair for the viewer, and each side is an address of its own document', () => {
    expect(changeRegions(card.changes)).toEqual([
      { box: [0.6, 0.1, 0.8, 0.2] },
      { box: [0.1, 0.5, 0.4, 0.7] },
    ])
    expect(sidePlace(OLDER, 'Older Fassung', 2)).toEqual({
      document: { id: OLDER, name: 'Older Fassung', shelf: 'stored' },
      page: 2,
      frame: 'page',
      region: null,
    })
  })

  test('marks every change on both pages once they are drawn', async () => {
    restore = installLayoutObservers({ frameWidth: 320 })
    render(<RevisionCompareCard {...props} />)
    await waitFor(() => expect(screen.getAllByTestId('region-mark')).toHaveLength(4))
    for (const side of screen.getAllByTestId('revision-compare-side')) {
      expect(within(side).getAllByTestId('region-mark')).toHaveLength(2)
    }
  })

  test('opens a side at the page with every box on it, by keyboard', async () => {
    restore = installLayoutObservers({ frameWidth: 320 })
    const user = userEvent.setup()
    render(<RevisionCompareCard {...props} />)
    await waitFor(() => expect(screen.getAllByTestId('region-mark')).toHaveLength(4))

    screen.getByRole('button', { name: 'Older Fassung, page 2: open with the changes' }).focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByTestId('pdf-viewer-dialog')
    await waitFor(() => expect(within(dialog).getAllByTestId('region-mark')).toHaveLength(2))
  })

  test('without a change, both pages are still shown, unmarked, with the sentence', () => {
    render(<RevisionCompareCard {...props} changes={[]} summary={['keine sichtbare Änderung']} />)
    expect(screen.getAllByTestId('revision-compare-side')).toHaveLength(2)
    expect(screen.queryByTestId('region-mark')).toBeNull()
    expect(screen.getByTestId('revision-compare-summary')).toHaveTextContent('keine sichtbare Änderung')
  })

  test('the schema refuses image bytes', () => {
    expect(() => revisionCompareCardSchema.parse({ ...card, summary: ['data:image/png;base64,AAAA'] })).toThrow()
  })
})

describe('the older side of a comparison read from the drawings', () => {
  test('draws each box where the change lies on the older sheet', () => {
    const marks = [{ box: [0.5, 0.5, 0.6, 0.6] as [number, number, number, number] }]
    const [moved] = olderRegions(marks, [1, 0, 0, 1, 0.1, -0.05])
    expect(moved.box.map((value) => Number(value.toFixed(6)))).toEqual([0.4, 0.55, 0.5, 0.65])
  })

  test('keeps the boxes where they are without a placement', () => {
    const marks = [{ box: [0.1, 0.1, 0.2, 0.2] as [number, number, number, number] }]
    expect(olderRegions(marks, null)).toBe(marks)
    expect(olderRegions(marks, [0, 0, 0, 0, 0, 0])).toBe(marks)
  })
})
