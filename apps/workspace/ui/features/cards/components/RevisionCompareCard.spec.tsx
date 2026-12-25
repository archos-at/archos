import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { numberRegions } from '@/lib/documents/revision-compare-types'
import { comparedRegions, comparisonKey } from '@/shared/cards/compared-on-plan'
import { drawComparisonOn, useComparedOnPlan } from '@/features/chat/compared-on-plan'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { revisionCompareCardSchema } from '@/shared/cards/generated'
import { RevisionCompareCard, changeRegions, numberedChanges, sidePlace } from './RevisionCompareCard'

const state = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(state))
const compare = vi.hoisted(() => ({ open: vi.fn() }))
const view = vi.hoisted(() => ({ show: vi.fn() }))
vi.mock('@/features/chat/cited-in-view', () => ({ showCitedInView: view.show }))
vi.mock('@/lib/documents/compare-request', () => ({ requestRevisionCompare: compare.open }))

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
  compare.open.mockReset()
  view.show.mockReset().mockResolvedValue({ outcome: 'shown' })
  useComparedOnPlan.setState({ picked: null, dismissed: null, pointed: null, hovered: null, drawnOn: {} })
  useFilePreviewStore.setState({ file: null, hidden: false })
})
afterEach(() => restore())

const props = { olderId: card.older_id, newerId: card.newer_id, page: card.page, changes: card.changes, summary: card.summary }

const NAMES = { olderName: 'Grundriss_A.pdf', newerName: 'Grundriss_B.pdf' }
const KEY = comparisonKey(OLDER, NEWER, 2)
const COMPARISON = {
  older: { id: OLDER, filename: 'Grundriss_A.pdf' },
  newer: { id: NEWER, filename: 'Grundriss_B.pdf' },
  overlays: [
    { page: 2, x: 0.6, y: 0.1, w: 0.2, h: 0.1, label: 'Plankopf: Index B statt A' },
    { page: 2, x: 0.1, y: 0.5, w: 0.3, h: 0.2, label: 'Laufbreite 1,10 m statt 1,00 m' },
  ],
  page: 2,
}

describe('RevisionCompareCard', () => {
  test('lists the changes worth a look and says how many the comparison shows in all', () => {
    const changes = [
      ...[0.6, 0.7, 0.8, 0.9].map((y) => ({ region: [0.6, y, 0.2, 0.05], label: `Plankopf ${y}`, triage: { kind: 'sheet', sure: 0.9, matters: 0.1 } })),
      { region: [0.1, 0.5, 0.3, 0.2], label: 'Laufbreite 1,10 m statt 1,00 m', triage: { kind: 'dimension', sure: 0.9, matters: 0.9 } },
      { region: [0.1, 0.1, 0.1, 0.1], label: 'Neue Tür' },
    ] as const
    const parsed = revisionCompareCardSchema.parse({ ...card, changes }).changes
    const { rerender } = render(<RevisionCompareCard {...props} {...NAMES} changes={parsed} />)
    const lines = within(screen.getByTestId('revision-compare-summary')).getAllByRole('listitem')
    expect(lines.map((line) => line.textContent)).toEqual(['1Neue Tür', '2Laufbreite 1,10 m statt 1,00 m'])
    expect(screen.getByTestId('revision-compare-open')).toHaveTextContent('Open all 6 changes in the comparison')

    rerender(<RevisionCompareCard {...props} changes={parsed} />)
    expect(screen.queryByTestId('revision-compare-open')).toBeNull()
    expect(screen.getByTestId('revision-compare-minor')).toHaveTextContent('4 minor changes')
  })

  test('numbers a change as the comparison it opens does', () => {
    const changes = revisionCompareCardSchema.parse({
      ...card,
      changes: [
        { region: [0.6, 0.1, 0.2, 0.1], label: 'Plankopf', triage: { kind: 'sheet', sure: 0.9, matters: 0.1 } },
        { region: [0.1, 0.5, 0.3, 0.2], label: 'Laufbreite', triage: { kind: 'dimension', sure: 0.9, matters: 0.6 } },
        { region: [0.1, 0.1, 0.1, 0.1], label: 'Neue Tür', triage: { kind: 'opening', sure: 0.9, matters: 0.9 } },
      ],
    }).changes
    const inWindow = new Map(numberRegions(comparedRegions(changes, 2)).map(({ number, region }) => [region.label, number]))
    const { listed, minor } = numberedChanges(changes, 2)
    expect(listed.map(({ region }) => region.label)).toEqual(['Neue Tür', 'Laufbreite'])
    expect(minor).toBe(1)
    for (const { number, region } of listed) expect(number).toBe(inWindow.get(region.label))
  })

  test('lists small changes where nothing else changed', () => {
    const small = revisionCompareCardSchema.parse({
      ...card,
      changes: [{ region: [0.6, 0.1, 0.2, 0.1], label: 'Plankopf', triage: { kind: 'sheet', sure: 0.9, matters: 0.1 } }],
    }).changes
    const { listed, minor } = numberedChanges(small, card.page)
    expect(listed.map(({ number, region }) => [number, region.label])).toEqual([[1, 'Plankopf']])
    expect(minor).toBe(0)
  })

  test('the foot of the card opens both Fassungen in the comparison, at its page, with its changes', async () => {
    const user = userEvent.setup()
    render(<RevisionCompareCard {...props} {...NAMES} />)
    expect(screen.getByTestId('revision-compare-title')).toHaveTextContent('Grundriss, page 2')

    await user.click(screen.getByRole('button', { name: 'Grundriss, page 2: open in the comparison' }))

    expect(compare.open).toHaveBeenCalledWith(COMPARISON)
  })

  test('a change opens the plan beside the chat at that change', async () => {
    const user = userEvent.setup()
    render(<RevisionCompareCard {...props} {...NAMES} />)
    await user.click(screen.getByRole('button', { name: /Laufbreite/ }))
    expect(view.show).toHaveBeenCalledWith({ documentId: NEWER, documentName: 'Grundriss_B.pdf', page: 2 })
    expect(useComparedOnPlan.getState().pointed).toMatchObject({ comparison: KEY, number: 2 })
    expect(compare.open).not.toHaveBeenCalled()
  })

  test('a plan that cannot stand beside the chat opens in the comparison instead', async () => {
    view.show.mockResolvedValue({ outcome: 'failed' })
    const user = userEvent.setup()
    render(<RevisionCompareCard {...props} {...NAMES} />)
    await user.click(screen.getByRole('button', { name: /Laufbreite/ }))
    await waitFor(() => expect(compare.open).toHaveBeenCalledWith(COMPARISON))
  })

  test('a second press on the change the plan stands at steps back to the whole sheet', async () => {
    useFilePreviewStore.setState({ file: { id: NEWER } as never, hidden: false })
    drawComparisonOn(NEWER, KEY)
    const user = userEvent.setup()
    render(<RevisionCompareCard {...props} {...NAMES} />)
    const change = screen.getByRole('button', { name: /Laufbreite/ })
    await user.click(change)
    expect(change).toHaveAttribute('aria-pressed', 'true')
    await user.click(change)
    expect(change).toHaveAttribute('aria-pressed', 'false')
    expect(useComparedOnPlan.getState().pointed).toMatchObject({ comparison: KEY, number: null })
    expect(view.show).not.toHaveBeenCalled()
  })

  test('a change is a corner pair for the viewer, and the picture is an address of the newer document', () => {
    expect(changeRegions(numberedChanges(card.changes, 2).listed)).toEqual([
      { box: [0.6, 0.1, 0.8, 0.2], number: 1, quiet: false },
      { box: [0.1, 0.5, 0.4, 0.7], number: 2, quiet: false },
    ])
    expect(sidePlace(OLDER, 'Older revision', 2)).toEqual({
      document: { id: OLDER, name: 'Older revision', shelf: 'stored' },
      page: 2,
      frame: 'page',
      region: null,
    })
  })

  test('marks every listed change on the one picture once it is drawn', async () => {
    restore = installLayoutObservers({ frameWidth: 320 })
    render(<RevisionCompareCard {...props} />)
    await waitFor(() => expect(within(screen.getByTestId('revision-compare-show')).getAllByTestId('region-mark')).toHaveLength(2))
  })

  test('without a change the sheet is still shown, unmarked, with the sentence', () => {
    render(<RevisionCompareCard {...props} changes={[]} summary={['keine sichtbare Änderung']} />)
    expect(screen.getByTestId('revision-compare-show')).toBeTruthy()
    expect(screen.queryByTestId('region-mark')).toBeNull()
    expect(screen.getByTestId('revision-compare-summary')).toHaveTextContent('keine sichtbare Änderung')
  })

  test('the schema refuses image bytes', () => {
    expect(() => revisionCompareCardSchema.parse({ ...card, summary: ['data:image/png;base64,AAAA'] })).toThrow()
  })
})
