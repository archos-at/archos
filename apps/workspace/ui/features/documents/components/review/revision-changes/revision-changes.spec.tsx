import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen } from '@/test-utils'
import { translatorFor } from '@/i18n/namespace'
import { PRODUCT_NAME } from '@/lib/brand'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AnnotationView } from '@/lib/annotations/types'
import type { ComparisonView, RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'
import { useHoldToPeek } from '../../../hooks/use-hold-to-peek'
import { AlignmentFailed } from './alignment-failed'
import { CarriedMetaLine } from './carried-meta'
import { ChangeBeforeOutline } from './change-before-outline'
import { ChangeCardBody } from './change-card-body'
import { RevisionChangesChip } from './changes-chip'
import { alignmentWords, DifferencesLine } from './differences-line'

const comparison = (overrides: Partial<ComparisonView> = {}): ComparisonView => ({
  id: 'cmp-1',
  page: 1,
  state: 'aligned',
  reasons: [],
  alignedBy: 'texts',
  pickedBy: null,
  matrix: [1, 0, 0, 1, 0, 0],
  anchors: 11,
  grid: ['1', '2', '7', 'A', 'B', 'D'],
  maxDeviationMm: 0,
  detectsFromMm: 1,
  scale: 100,
  titleBlockExcluded: true,
  notCompared: ['line_weight', 'colour', 'images'],
  differences: 31,
  leftOut: 0,
  comparedAt: '2026-12-15T10:00:00Z',
  olderDocumentId: 'doc-a',
  olderVersionId: 'v3',
  ...overrides,
})

const changes = (comparisons: ComparisonView[]): RevisionChangesResponse => ({
  comparisons,
  answers: [{ annotationId: '11', state: 'changed_here', placed: null }],
  revision: { number: 4, olderNumber: 3, uploadedBy: 'anna', uploadedByName: 'Anna Berger', uploadedAt: '2026-12-15T09:00:00Z' },
  bulkNotes: [],
})

const MOVED_FROM = { x: 0.4, y: 0.3, w: 0.05, h: 0.02 }

const change = (id: string, notedBy: string[] = [], beforeBox: typeof MOVED_FROM | null = null) =>
  ({
    id,
    kind: 'change',
    change: { revision: 4, guard: null, kind: 'value', area: 'Unit 9 bath', before: '3.9 m²', after: '3.6 m²', beforeBox },
    notedBy: notedBy.map((personId) => ({ personId, name: null, notedAt: '2026-12-16T09:00:00Z' })),
  }) as AnnotationView

describe('RevisionChangesChip (v11, v20)', () => {
  it('says what the revision changed and what the reader notes, and turns the lens off and on', () => {
    const toggleLens = vi.fn()
    render(
      <RevisionChangesChip
        revisionChanges={{ changes: changes([comparison()]), state: 'aligned', lensOn: true, toggleLens }}
        annotations={[change('23'), change('24', ['me']), change('25')]}
        personId="me"
      />
    )
    const chip = screen.getByTestId('revision-changes-chip')
    expect(chip).toHaveTextContent('4 changes since Revision 3 · 2 to note')
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(chip)
    expect(toggleLens).toHaveBeenCalled()
  })

  it('says it could not compare, and never a count', () => {
    render(
      <RevisionChangesChip
        revisionChanges={{ changes: changes([comparison({ state: 'failed', reasons: [{ reason: 'page_size', side: null, count: null }] })]), state: 'failed', lensOn: false, toggleLens: vi.fn() }}
        annotations={[change('23')]}
        personId="me"
      />
    )
    expect(screen.getByTestId('revision-changes-chip')).toHaveTextContent('Couldn’t compare to Revision 3')
    expect(screen.getByTestId('revision-changes-chip')).not.toHaveTextContent('changes since')
  })
})

describe('the differences line (v11)', () => {
  it('counts the differences and says what was not compared', () => {
    render(<DifferencesLine comparisons={[comparison()]} pickedByName={null} />)
    expect(screen.getByTestId('revision-differences')).toHaveTextContent('31 differences · line weights and colours not compared')
  })

  it('explains how the revisions were laid on each other, in the building’s units', () => {
    const t = translatorFor(filesCopy, 'en')
    expect(alignmentWords(t, comparison(), 'en', null).join(' ')).toBe(
      'Aligned on grid 1–7 and A–D. Detects shifts from 10 cm. Title block excluded. Line weights, colours and images are not compared.'
    )
    expect(alignmentWords(t, comparison({ alignedBy: 'points', maxDeviationMm: 4 }), 'en', 'Matthias Huber', 2)).toEqual([
      'Aligned by two grid points Matthias Huber picked.',
      'Max. deviation 4 mm on paper.',
      'Detects shifts from 10 cm.',
      'Title block excluded.',
      'Line weights, colours and images are not compared.',
      '2 more differences are counted, not listed.',
    ])
  })

  it('says how well two picked points hold', () => {
    render(<DifferencesLine comparisons={[comparison({ alignedBy: 'points', maxDeviationMm: 4 })]} pickedByName={null} />)
    expect(screen.getByTestId('revision-aligned-by-points')).toHaveTextContent('aligned · max. deviation 4 mm on paper')
  })
})

describe('ChangeCardBody (v15)', () => {
  it('shows the value before and after, where it came from, and notes it', async () => {
    const onNoted = vi.fn(async () => undefined)
    const onAnnotate = vi.fn()
    render(
      <ChangeCardBody annotation={change('25', [], MOVED_FROM)} revision={changes([]).revision} personId="me" onNoted={onNoted} onAnnotate={onAnnotate} />
    )
    expect(screen.getByTestId('change-card-values')).toHaveTextContent('Unit 9 bath: 3.9 m² 3.6 m²')
    expect(screen.getByText('3.9 m²').tagName).toBe('S')
    expect(screen.getByText(/In Revision 4, uploaded by Anna Berger · 15 Dec/)).toBeInTheDocument()
    expect(screen.getByText('No annotation asked for it. The dashed line is Revision 3.')).toBeInTheDocument()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Noted' })))
    expect(onNoted).toHaveBeenCalledWith(['25'])
    fireEvent.click(screen.getByRole('button', { name: 'Annotate' }))
    expect(onAnnotate).toHaveBeenCalled()
  })

  it('promises no dashed line where the revision before drew nothing elsewhere', () => {
    render(<ChangeCardBody annotation={change('25')} revision={changes([]).revision} personId="me" onNoted={vi.fn()} onAnnotate={vi.fn()} />)
    expect(screen.getByText('No annotation asked for it.')).toBeInTheDocument()
    expect(screen.queryByText(/dashed line/)).toBeNull()
  })

  it('draws the dashed line where a moved piece stood, and nothing for a change in place', () => {
    const { container, rerender } = render(<ChangeBeforeOutline annotation={change('25', [], MOVED_FROM)} ink="red" />)
    expect(screen.getByTestId('review-change-before')).toHaveStyle({ left: '40%', top: '30%', width: '5%', height: '2%' })
    rerender(<ChangeBeforeOutline annotation={change('25')} ink="red" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('cannot be noted twice by the same person', () => {
    render(<ChangeCardBody annotation={change('25', ['me'])} revision={null} personId="me" onNoted={vi.fn()} onAnnotate={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Noted' })).toBeDisabled()
  })
})

describe('AlignmentFailed (v20)', () => {
  it('says why, that nothing is listed or pinned, and offers two grid points', () => {
    render(
      <AlignmentFailed
        documentId="doc-a"
        revisionChanges={{
          changes: changes([
            comparison({
              state: 'failed',
              reasons: [
                { reason: 'axes_unread', side: 'newer', count: null },
                { reason: 'page_size', side: null, count: null },
              ],
            }),
          ]),
          state: 'failed',
          align: vi.fn(),
        }}
        loadSource={() => new Promise(() => {})}
      />
    )
    const block = screen.getByTestId('revision-alignment-failed')
    expect(block).toHaveTextContent('Couldn’t compare to Revision 3')
    expect(block).toHaveTextContent(
      `The grid labels on Revision 4 are not printed as text, so ${PRODUCT_NAME} can’t read them. Frame and title block are cropped and scaled differently.`
    )
    expect(block).toHaveTextContent('Until then no change is listed and no pin is placed.')
    fireEvent.click(screen.getByRole('button', { name: 'Align by two grid points' }))
    expect(screen.getByTestId('align-by-points-dialog')).toBeInTheDocument()
  })

  it('offers no points where points cannot help', () => {
    render(
      <AlignmentFailed
        documentId="doc-a"
        revisionChanges={{ changes: changes([comparison({ state: 'failed', reasons: [{ reason: 'scanned', side: 'newer', count: null }] })]), state: 'failed', align: vi.fn() }}
      />
    )
    expect(screen.getByTestId('revision-alignment-failed')).toHaveTextContent('Revision 4 is a scan')
    expect(screen.queryByRole('button', { name: 'Align by two grid points' })).toBeNull()
  })
})

describe('CarriedMetaLine (v3)', () => {
  it('says the pin was not found and offers to place it again', () => {
    const onPlaceAgain = vi.fn()
    render(<CarriedMetaLine meta={{ key: 'notFound', values: {}, tone: 'warning', placeAgain: true }} onPlaceAgain={onPlaceAgain} />)
    expect(screen.getByTestId('review-row-carried')).toHaveTextContent('not found')
    fireEvent.click(screen.getByRole('button', { name: 'Place again' }))
    expect(onPlaceAgain).toHaveBeenCalled()
  })
})

describe('useHoldToPeek', () => {
  it('shows the revision before while B is held, never while typing', () => {
    const { result } = renderHook(() => useHoldToPeek(true))
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' })))
    expect(result.current).toBe(true)
    act(() => void window.dispatchEvent(new KeyboardEvent('keyup', { key: 'b' })))
    expect(result.current).toBe(false)

    const input = document.createElement('input')
    document.body.appendChild(input)
    act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true })))
    expect(result.current).toBe(false)
    input.remove()
  })
})
