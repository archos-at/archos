import { act, fireEvent, render, screen } from '@/test-utils'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { NO_RATINGS_FILTERS, type RatingsFilters } from '@/lib/feedback/filters'
import { FeedbackFilterRow } from './feedback-filter-row'

const PAUSE_MS = 300
let arrive: (query: string | null) => void

function Page({ onCommit }: { onCommit: (query: string | null) => void }) {
  const [filters, setFilters] = useState<RatingsFilters>(NO_RATINGS_FILTERS)
  arrive = (query) => setFilters((current) => ({ ...current, query }))
  return <FeedbackFilterRow filters={filters} onFiltersChange={(next) => onCommit(next.query)} options={null} />
}

const field = () => screen.getByRole('textbox', { name: 'Search questions and answers…' })
const type = (value: string) => fireEvent.change(field(), { target: { value } })
const pause = () => act(() => vi.advanceTimersByTimeAsync(PAUSE_MS))

describe('FeedbackFilterRow search', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  test('keeps the space typed before a pause', async () => {
    const onCommit = vi.fn((query: string | null) => arrive(query))
    render(<Page onCommit={onCommit} />)
    type('Fire ')
    await pause()
    expect(onCommit).toHaveBeenLastCalledWith('Fire')
    expect(field()).toHaveValue('Fire ')
    type('Fire doors')
    await pause()
    expect(onCommit).toHaveBeenLastCalledWith('Fire doors')
    expect(field()).toHaveValue('Fire doors')
  })

  test('keeps what is typed while earlier searches are still on their way', async () => {
    const onCommit = vi.fn()
    render(<Page onCommit={onCommit} />)
    type('Fi')
    await pause()
    type('Fire')
    await pause()
    type('Fire do')
    act(() => arrive('Fi'))
    expect(field()).toHaveValue('Fire do')
    act(() => arrive('Fire'))
    expect(field()).toHaveValue('Fire do')
    await pause()
    expect(onCommit.mock.calls).toEqual([['Fi'], ['Fire'], ['Fire do']])
  })

  test('follows a search set from outside, also back to an earlier one', async () => {
    render(<Page onCommit={(query) => arrive(query)} />)
    type('Fire')
    await pause()
    type('Stairs')
    await pause()
    act(() => arrive('Fire'))
    expect(field()).toHaveValue('Fire')
    act(() => arrive(null))
    expect(field()).toHaveValue('')
  })
})
