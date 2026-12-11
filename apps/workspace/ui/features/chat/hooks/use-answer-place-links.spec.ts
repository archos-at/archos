import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@/test-utils'
import type { AnswerPlaceOpeners, AnswerPlaceTarget } from '@/features/documents/open-answer-place'
import { validateAnswerCards } from '@/shared/cards/schemas'
import { useAnswerPlaceLinks } from './use-answer-place-links'

const openAnswerPlace = vi.hoisted(() => vi.fn((..._: unknown[]) => Promise.resolve(true)))
vi.mock('@/features/documents/open-answer-place', () => ({ openAnswerPlace }))

const PLAN = '00000000-0000-4000-8000-0000000000c1'
const INDEX_B = '00000000-0000-4000-8000-0000000000b2'
const ANSWERED = new Date('2026-12-05T10:00:00Z')
const LETTERED = validateAnswerCards([
  {
    type: 'look',
    document: { id: PLAN, name: 'Grundriss EG.pdf', shelf: 'stored' },
    items: [
      { origin: 'answer', letter: 'A', page: 2, frame: 'page', scope: 'point', point: [0.4, 0.5] },
      { origin: 'answer', letter: 'B', page: 2, frame: 'page', scope: 'region', region: [0.1, 0.2, 0.3, 0.1], revision_id: INDEX_B },
    ],
  },
])

const mount = (props: Partial<Parameters<typeof useAnswerPlaceLinks>[0]>) =>
  renderHook(() => useAnswerPlaceLinks({ messageId: 'm1', answeredAt: ANSWERED, cards: LETTERED, projectId: 'p1', settled: true, ...props }))

const links = (props: Partial<Parameters<typeof useAnswerPlaceLinks>[0]>) => mount(props).result.current.links

describe('useAnswerPlaceLinks', () => {
  it('says a settled follow-up whose cards letter no place drew none of its letters', () => {
    const places = links({ cards: undefined })

    expect(places?.has('A')).toBe(false)
  })

  it('opens a letter its card places on the document it lies on', () => {
    const places = links({})

    expect(places?.has('A')).toBe(true)
    places?.open?.('A')
    expect(openAnswerPlace).toHaveBeenCalledWith(
      {
        messageId: 'm1',
        answeredAt: ANSWERED,
        place: expect.objectContaining({ documentId: PLAN, letter: 'A', page: 2, revisionId: null }),
        projectId: 'p1',
      },
      { onOtherRevision: expect.any(Function) }
    )
  })

  it('opens a letter on another Fassung than the view shows in the dialog, at its Fassung, page and region', async () => {
    const view = mount({})
    openAnswerPlace.mockImplementationOnce(async (target, openers) => {
      const { onOtherRevision } = openers as AnswerPlaceOpeners
      onOtherRevision((target as AnswerPlaceTarget).place)
      return true
    })

    await act(async () => view.result.current.links?.open?.('B'))

    expect(view.result.current.revisionPlace).toEqual({
      document: { id: PLAN, name: 'Grundriss EG.pdf', shelf: 'stored' },
      page: 2,
      frame: 'page',
      region: [0.1, 0.2, 0.3, 0.1],
      point: null,
      revisionId: INDEX_B,
      label: 'B',
    })
    act(() => view.result.current.closeRevisionPlace())
    expect(view.result.current.revisionPlace).toBeNull()
  })

  it('gives the dialog the letter that opened it, for focus to return to when it closes', async () => {
    const view = mount({})
    const letter = document.createElement('button')
    document.body.append(letter)
    letter.focus()
    openAnswerPlace.mockImplementationOnce(async (target, openers) => {
      const { onOtherRevision } = openers as AnswerPlaceOpeners
      onOtherRevision((target as AnswerPlaceTarget).place)
      return true
    })

    await act(async () => view.result.current.links?.open?.('B'))

    expect(view.result.current.revisionOpener).toBe(letter)
    act(() => view.result.current.closeRevisionPlace())
    expect(view.result.current.revisionOpener).toBeNull()
    letter.remove()
  })

  it('decides nothing while the answer is still written', () => {
    expect(links({ settled: false })).toBeUndefined()
  })

  it('offers no press where the answer cannot open a document, or has no time to read its places by', () => {
    const places = links({ messageId: undefined })

    expect(places?.has('A')).toBe(true)
    expect(places?.open).toBeUndefined()
    expect(links({ answeredAt: undefined })?.open).toBeUndefined()
  })
})
