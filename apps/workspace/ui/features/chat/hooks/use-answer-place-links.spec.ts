import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import { validateAnswerCards } from '@/shared/cards/schemas'
import { useAnswerPlaceLinks } from './use-answer-place-links'

const openAnswerPlace = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('@/features/documents/open-answer-place', () => ({ openAnswerPlace }))

const PLAN = '00000000-0000-4000-8000-0000000000c1'
const LETTERED = validateAnswerCards([
  {
    type: 'look',
    document: { id: PLAN, name: 'Grundriss EG.pdf', shelf: 'stored' },
    items: [{ origin: 'answer', letter: 'A', page: 2, frame: 'page', scope: 'point', point: [0.4, 0.5] }],
  },
])

const links = (props: Partial<Parameters<typeof useAnswerPlaceLinks>[0]>) =>
  renderHook(() =>
    useAnswerPlaceLinks({ messageId: 'm1', cards: LETTERED, projectId: 'p1', settled: true, ...props })
  ).result.current

describe('useAnswerPlaceLinks', () => {
  it('says a settled follow-up whose cards letter no place drew none of its letters', () => {
    const places = links({ cards: undefined })

    expect(places?.has('A')).toBe(false)
  })

  it('opens a letter its card places on the document it lies on', () => {
    const places = links({})

    expect(places?.has('A')).toBe(true)
    places?.open?.('A')
    expect(openAnswerPlace).toHaveBeenCalledWith({ messageId: 'm1', documentId: PLAN, letter: 'A', projectId: 'p1' })
  })

  it('decides nothing while the answer is still written', () => {
    expect(links({ settled: false })).toBeUndefined()
  })

  it('offers no press where the answer cannot open a document', () => {
    const places = links({ messageId: undefined })

    expect(places?.has('A')).toBe(true)
    expect(places?.open).toBeUndefined()
  })
})
