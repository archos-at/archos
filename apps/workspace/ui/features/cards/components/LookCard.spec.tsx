import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import { lookCardSchema } from '@/shared/cards/generated'
import { placeFileUrl } from '@/features/knowledge/lib/page-place'
import { looksAtNothing } from '@/shared/cards/look'
import { AnswerDataProvider } from '@/shared/components/MarkdownRenderer/answer-block-context'
import { LookCard, lookItemPlace } from './LookCard'
import { AnswerCards } from './AnswerCards'
import { PRODUCT_NAME } from '@/lib/brand'

const state = vi.hoisted((): FakePdfState => ({ fail: false, pages: [], destroyed: 0 }))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(state))

const DOCUMENT = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Grundriss EG.pdf', shelf: 'stored' as const }
const parsed = (items: Record<string, unknown>[]) => lookCardSchema.parse({ document: DOCUMENT, items }).items
const ITEMS = parsed([
  {
    origin: 'look' as const,
    page: 2,
    frame: 'page' as const,
    scope: 'region' as const,
    region: [0.62, 0.04, 0.34, 0.22],
    where: 'oben rechts',
    question: 'Maßstab im Plankopf?',
    reading: 'M 1:100',
  },
  {
    origin: 'reference' as const,
    page: 2,
    frame: 'page' as const,
    scope: 'region' as const,
    region: [0.58, 0.34, 0.14, 0.22],
    where: 'in der Seitenmitte',
    label: 'Laufbreite 1,10 m',
  },
])

let restore: () => void = () => undefined
beforeEach(() => {
  state.fail = false
  state.pages = [{ items: [] }, { items: [] }, { items: [] }]
})
afterEach(() => restore())

describe('LookCard', () => {
  test('names each place, and a reference’s label on it', () => {
    render(<LookCard document={DOCUMENT} items={ITEMS} />)
    const card = screen.getByTestId('look-card')
    expect(within(card).getByText('Grundriss EG.pdf')).toBeInTheDocument()
    const [look, reference] = screen.getAllByTestId('look-item')
    expect(look).toHaveTextContent('p. 2 · oben rechts')
    expect(reference).toHaveAttribute('data-origin', 'reference')
    expect(reference).toHaveTextContent('Shown on p. 2 · in der Seitenmitte')
    expect(reference).toHaveTextContent('Laufbreite 1,10 m')
  })

  test('draws a place the answer names as a shown place under its lettered dot, the mark the answer’s text uses', () => {
    const [named] = parsed([
      { origin: 'answer', letter: 'A', page: 2, scope: 'point', point: [0.4, 0.5] },
    ])
    render(<LookCard document={DOCUMENT} items={[named]} />)
    const item = screen.getByTestId('look-item')
    expect(item).toHaveAttribute('data-origin', 'answer')
    expect(item).toHaveTextContent('Shown on p. 2')
    const letter = within(item).getByTestId('answer-place')
    expect(letter).toHaveAttribute('data-letter', 'A')
    expect(letter.querySelector('[data-slot="place-dot"]')).toHaveTextContent('A')
    expect(lookItemPlace(DOCUMENT, named).label).toBe('A')
    expect(screen.queryByRole('button', { name: 'Explanation' })).toBeNull()
  })

  test('letters the spot an answer showed when its text named none, as the plan draws it', () => {
    render(<LookCard document={DOCUMENT} items={ITEMS} />)
    const [look, reference] = screen.getAllByTestId('look-item')
    expect(within(reference!).getByTestId('answer-place')).toHaveAttribute('data-letter', 'A')
    expect(within(look!).queryByTestId('answer-place')).toBeNull()
    expect(lookItemPlace(DOCUMENT, ITEMS[1]!, 'A').label).toBe('A')
  })

  test('folds the explanation, and opens it on a press: the question, the reading, marked as read', async () => {
    const user = userEvent.setup()
    render(<LookCard document={DOCUMENT} items={ITEMS} />)
    const trigger = screen.getByRole('button', { name: 'Explanation' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Maßstab im Plankopf?')).toBeNull()
    expect(screen.queryByTestId('look-reading')).toBeNull()
    expect(screen.queryByTestId('look-reading-note')).toBeNull()
    expect(screen.getAllByTestId('look-item')).toHaveLength(2)

    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const panel = screen.getByTestId('look-explanation')
    expect(trigger).toHaveAttribute('aria-controls', panel.id)
    expect(panel).toHaveTextContent('p. 2 · oben rechts')
    expect(panel).toHaveTextContent('Maßstab im Plankopf?')
    expect(within(panel).getByTestId('look-reading')).toHaveTextContent('Read: M 1:100')
    expect(within(panel).getByTestId('look-reading')).toHaveAttribute('title', `Read off the page by ${PRODUCT_NAME}, not measured.`)
    expect(within(panel).getByTestId('look-reading-note')).toHaveTextContent('not measured')
    expect(panel).not.toHaveTextContent('Laufbreite')
  })

  test('without a question or a reading, nothing to unfold and no note about readings', () => {
    render(<LookCard document={DOCUMENT} items={parsed([{ page: 1, scope: 'overview' }])} />)
    expect(screen.getByTestId('look-item')).toHaveTextContent('p. 1 · whole page')
    expect(screen.queryByRole('button', { name: 'Explanation' })).toBeNull()
    expect(screen.queryByTestId('look-reading-note')).toBeNull()
  })

  test('one place: the explanation does not repeat its address', async () => {
    const user = userEvent.setup()
    render(<LookCard document={DOCUMENT} items={[ITEMS[0]!]} />)
    await user.click(screen.getByRole('button', { name: 'Explanation' }))
    expect(screen.getByTestId('look-explanation')).not.toHaveTextContent('oben rechts')
  })

  test('a card that holds only counts says them, with the places to check apart, and one without rings shows nothing', () => {
    const rings = [{ region: [0.1, 0.2, 0.01, 0.01] }, { region: [0.5, 0.6, 0.01, 0.01], unsure: true }]
    const counted = {
      ...lookCardSchema.parse({
        document: DOCUMENT,
        items: [],
        counts: [{ page: 1, what: 'Steckdose', total: 1, unsure: 1, rings }],
      }),
      type: 'look' as const,
    }
    expect(counted.counts?.[0]?.rings.map((ring) => ring.unsure)).toEqual([false, true])
    expect(looksAtNothing(counted)).toBe(false)
    expect(looksAtNothing({ ...counted, counts: [] })).toBe(true)
    expect(looksAtNothing({ ...lookCardSchema.parse({ document: DOCUMENT, items: [ITEMS[0]!] }), type: 'look' })).toBe(false)
    render(<AnswerCards cards={[counted]} />)
    expect(screen.getByTestId('look-card')).toHaveTextContent('1 × Steckdose, 1 to check')
    expect(screen.queryByTestId('look-item')).toBeNull()
  })

  test('a count is pressed like a place: all of it, then each place to check in turn, then back', () => {
    const rings = [0.1, 0.4, 0.7].map((x, index) => ({ region: [x, 0.2, 0.01, 0.01], unsure: index > 0 }))
    const { items, counts } = lookCardSchema.parse({ document: DOCUMENT, items: [], counts: [{ page: 1, what: 'Steckdose', total: 1, unsure: 2, rings }] })
    const open = vi.fn()
    const close = vi.fn()
    const at = (held: string | null) => (
      <AnswerDataProvider value={{ places: { lit: null, has: () => true, held, open, close } }}>
        <LookCard document={DOCUMENT} items={items} counts={counts} />
      </AnswerDataProvider>
    )
    const { rerender } = render(at(null))
    const key = () => open.mock.lastCall?.[0] as string
    fireEvent.click(screen.getByTestId('answer-count'))
    rerender(at(key()))
    expect(screen.getByTestId('answer-count')).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByTestId('answer-count-check'))
    const first = key()
    rerender(at(first))
    expect(screen.getByTestId('answer-count-check')).toHaveTextContent('1 of 2 to check')
    fireEvent.click(screen.getByTestId('answer-count-check'))
    expect(key()).not.toBe(first)
    rerender(at(key()))
    expect(close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('answer-count-check'))
    expect(close).toHaveBeenCalledTimes(1)
  })

  test('an item that names its Fassung is drawn from that Fassung, not the current one', () => {
    const [item] = parsed([{ page: 1, scope: 'overview', revision_id: 'version-7' }])
    expect(placeFileUrl(lookItemPlace(DOCUMENT, item!))).toBe(`/api/documents/${DOCUMENT.id}/file?versionId=version-7`)
    const [current] = parsed([{ page: 1, scope: 'overview' }])
    expect(placeFileUrl(lookItemPlace(DOCUMENT, current!))).toBe(`/api/documents/${DOCUMENT.id}/file`)
  })

  test('draws each place on screen and opens the document at it, with the box, by keyboard', async () => {
    restore = installLayoutObservers({ frameWidth: 320 })
    const user = userEvent.setup()
    render(<LookCard document={DOCUMENT} items={ITEMS} />)
    await waitFor(() => expect(screen.getAllByTestId('region-mark')).toHaveLength(2))

    const [first] = screen.getAllByRole('button', { name: 'Open Grundriss EG.pdf at p. 2' })
    first!.focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByTestId('pdf-viewer-dialog')
    expect(within(dialog).getByText('Grundriss EG.pdf')).toBeInTheDocument()
    await waitFor(() => expect(within(dialog).getAllByTestId('region-mark').length).toBeGreaterThan(0))
  })
})
