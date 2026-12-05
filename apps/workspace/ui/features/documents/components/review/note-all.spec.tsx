import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@/test-utils'
import type { AnnotationView } from '@/lib/annotations/types'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import type { DocumentReview } from '../../hooks/use-document-review'
import { ChangeGroups, GROUP_CHANGES_FROM, NoteAll } from './note-all'

const change = (id: string, area: string | null, guard: 'level' | 'dimension' | 'fire_rating' | null = null) =>
  ({ id, kind: 'change', change: { revision: 5, guard, kind: 'value', area, before: null, after: null } }) as AnnotationView

const reviewWith = () => {
  const note = vi.fn(async () => ({ noted: [], needsALook: [], bulkNote: null }))
  return { review: { round: { note } } as unknown as DocumentReview, note }
}

const UNIT_4 = [change('a', 'Unit 4'), change('b', 'Unit 4', 'fire_rating'), change('c', 'Unit 4'), change('d', 'Unit 4'), change('e', 'Unit 4'), change('f', 'Unit 4')]

describe('noting an area at once (v21)', () => {
  it('asks once, notes the unguarded, names what needs a look and the bulk note it keeps', async () => {
    const { review, note } = reviewWith()
    render(<NoteAll review={review} changes={UNIT_4} group={{ by: 'area', label: 'Unit 4' }} />)

    fireEvent.click(screen.getByRole('button', { name: 'Note all 6' }))
    const confirm = await screen.findByTestId('review-note-all-confirm')
    expect(within(confirm).getByText('Note all 6 changes in Unit 4?')).toBeInTheDocument()
    expect(confirm).toHaveTextContent('Notes 5.')
    expect(confirm).toHaveTextContent('1 change to a fire rating needs a look.')
    expect(confirm).toHaveTextContent(`Recorded as one bulk note: “noted 5 in Unit 4 · ${formatShortDay(localCalendarDay(), 'en')}”.`)

    fireEvent.click(within(confirm).getByRole('button', { name: 'Note 5' }))
    expect(note).toHaveBeenCalledWith(['a', 'b', 'c', 'd', 'e', 'f'], true, { by: 'area', label: 'Unit 4' })
  })

  it('notes at once when nothing in it needs a look', () => {
    const { review, note } = reviewWith()
    render(<NoteAll review={review} changes={[change('a', null), change('b', null)]} />)

    fireEvent.click(screen.getByRole('button', { name: 'Note all 2' }))
    expect(note).toHaveBeenCalledWith(['a', 'b'], true, undefined)
  })

  it('offers nothing to do at once when every change left needs a look', () => {
    const { review } = reviewWith()
    render(<NoteAll review={review} changes={[change('a', 'Corridor', 'level')]} />)

    expect(screen.queryByTestId('review-note-all')).toBeNull()
  })

  it('offers by area or by kind once the changes to note are many', () => {
    const { review } = reviewWith()
    const onBy = vi.fn()
    const many = Array.from({ length: GROUP_CHANGES_FROM }, (_, index) => change(String(index), 'Unit 1'))
    render(<NoteAll review={review} changes={many} by="area" onBy={onBy} />)

    expect(screen.getByRole('button', { name: 'by area' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'by kind' }))
    expect(onBy).toHaveBeenCalledWith('kind')
  })
})

describe('ChangeGroups', () => {
  it('folds the changes into one row per area with its count, and opens one to its items', () => {
    const { review } = reviewWith()
    render(
      <ChangeGroups
        review={review}
        changes={[...UNIT_4, change('g', 'Corridor'), change('h', null)]}
        by="area"
        renderItems={(items) => <p data-testid="items">{items.map((item) => item.id).join(',')}</p>}
      />
    )

    const rows = screen.getAllByTestId('review-change-group')
    expect(rows.map((row) => row.querySelector('button')?.textContent)).toEqual(['Unit 4· 6', 'Corridor· 1', 'Elsewhere on the sheet· 1'])
    fireEvent.click(within(rows[1]).getByRole('button', { name: /Corridor/ }))
    expect(screen.getByTestId('items')).toHaveTextContent('g')
  })
})
