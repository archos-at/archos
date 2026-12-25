import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { answersShownOn, forgetAnswerPick, hoverAnswerPlace, leaveAnswerPlace, pointAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { useChatStore } from '@/features/chat/store'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import { answerMessage, lookCard, lookItem } from '@/shared/cards/answer-places.fixtures'
import { fireEvent, render, screen } from '@/test-utils'
import type { AnswerOnPlan } from '@/shared/cards/answer-places'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { AnswerPlacesLayer, citedFocus, planRevisionOf, REVISIONS_LOADING, usePlanAnswer, type PlanAnswerOptions } from './plan-answer'

describe('citedFocus', () => {
  it('fits every region a citation marks on its page, centred on them', () => {
    const focus = citedFocus(2, [{ box: [0.1, 0.2, 0.2, 0.3] }, { box: [0.4, 0.1, 0.5, 0.25] }], 'cited:k')
    expect(focus).toEqual({ page: 2, x: 0.3, y: 0.2, key: 'cited:k', box: [0.1, 0.1, 0.5, 0.3] })
  })
})

const SHEET = { width: 1000, height: 700 }

const named = (id: string, documentId = 'doc-plan-answer', at = '2026-12-11T09:00:00Z') =>
  answerMessage(
    id,
    [
      lookCard(documentId, [
        lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.2, 0.1, 0.1] }),
        lookItem({ origin: 'answer', letter: 'B', point: [0.6, 0.5] }),
        lookItem({ origin: 'answer', letter: 'C', page: 2, point: [0.5, 0.5] }),
      ]),
    ],
    'assistant',
    new Date(at)
  )

function converse(...messages: ReturnType<typeof named>[]): void {
  act(() => useChatStore.setState({ currentConversation: { id: 'conv-1', messages } as never }))
}

const showOnScreen = (documentId: string, hidden = false) =>
  act(() => useFilePreviewStore.setState({ file: { id: documentId } as never, mode: 'peek', hidden }))

function mount(documentId: string, over: Partial<PlanAnswerOptions> = {}) {
  const look = vi.fn()
  const view = renderHook((options: PlanAnswerOptions) => usePlanAnswer(documentId, options), {
    initialProps: { enabled: true, look, revision: null, targeted: false, ...over },
  })
  return { look, view }
}

let documents = 0
const freshDocument = () => `doc-plan-answer-${++documents}`

beforeEach(() => {
  forgetAnswerPick()
  useChatStore.setState({ currentConversation: null })
})

describe('the plan brings a new answer into view', () => {
  it('fits the named places on its first page, once per answer and document', () => {
    const doc = freshDocument()
    converse(named('m1', doc))
    const { look, view } = mount(doc)

    expect(look).toHaveBeenCalledTimes(1)
    const [[focus]] = look.mock.calls
    expect(focus).toMatchObject({ page: 1, key: `answer:${doc}:m1` })
    expect(focus.box[0]).toBeCloseTo(0.2)
    expect(focus.box[2]).toBeCloseTo(0.61)

    view.rerender({ enabled: true, look, revision: null, targeted: false })
    view.unmount()
    mount(doc)
    expect(look).toHaveBeenCalledTimes(1)
  })

  it('jumps again for the next answer', () => {
    const doc = freshDocument()
    converse(named('m1', doc))
    const { look } = mount(doc)
    converse(named('m1', doc), named('m2', doc))
    expect(look.mock.calls.map(([focus]) => focus.key)).toEqual([`answer:${doc}:m1`, `answer:${doc}:m2`])
  })

  it('never over a place the person was sent to', () => {
    const doc = freshDocument()
    converse(named('m1', doc))
    const { look } = mount(doc, { targeted: true })
    expect(look).not.toHaveBeenCalled()
  })

  it('goes to the letter the text points at instead, on its own document only', () => {
    const doc = freshDocument()
    converse(named('m1', doc))
    act(() => pointAnswerPlace('m1', 'B', 'text', doc))
    showOnScreen(doc)
    const { look } = mount(doc)
    expect(look.mock.calls.map(([focus]) => focus.key)).toEqual([expect.stringMatching(/^letter:/)])

    act(() => pointAnswerPlace('m1', 'A', 'text', 'another-document'))
    expect(look).toHaveBeenCalledTimes(1)
  })

  it('waits with a pressed letter until the plan is on screen', () => {
    const doc = freshDocument()
    converse(named('m1', doc))
    showOnScreen(doc, true)
    act(() => pointAnswerPlace('m1', 'B', 'text', doc))
    const { look } = mount(doc)
    expect(look).not.toHaveBeenCalled()

    showOnScreen(doc)
    expect(look.mock.calls.map(([focus]) => focus.key)).toEqual([expect.stringMatching(/^letter:/)])
  })

  it('is let go by a tap on the drawing, also where the plan fills a phone as a dialog', () => {
    const doc = freshDocument()
    converse(named('m1', doc))
    showOnScreen(doc)
    mount(doc)
    render(
      <div role="dialog">
        <div data-page="1">
          <span data-testid="drawing" />
          <button type="button" data-testid="on-the-drawing" />
        </div>
      </div>
    )
    const tap = (id: string) => {
      fireEvent.pointerDown(screen.getByTestId(id))
      fireEvent.click(screen.getByTestId(id))
    }
    act(() => pointAnswerPlace('m1', 'B', 'text', doc))
    act(() => tap('on-the-drawing'))
    expect(useAnswerOnPlan.getState().pointed?.letter).toBe('B')
    act(() => tap('drawing'))
    expect(useAnswerOnPlan.getState().pointed).toBeNull()
  })

  it('still fits a document opened after a letter was pressed on another one', () => {
    const doc = freshDocument()
    converse(named('m1', doc))
    act(() => pointAnswerPlace('m1', 'A', 'text', 'another-document'))
    const { look } = mount(doc)
    expect(look.mock.calls.map(([focus]) => focus.key)).toEqual([`answer:${doc}:m1`])
  })
})

describe('a new turn', () => {
  it('lets go of the answer a letter was picked in', () => {
    act(() => pointAnswerPlace('m1', 'A', 'text', 'doc'))
    expect(useAnswerOnPlan.getState().picked).toBe('m1')

    act(() => useChatStore.getState().beginTurn('conv-1', 'turn-2'))

    expect(useAnswerOnPlan.getState()).toMatchObject({ picked: null, pointed: null })
  })
})

describe('the Fassung on screen', () => {
  const revision = (number: number, uploadedAt: string, currentFrom = uploadedAt): SheetRevision =>
    ({ versionId: `v${number}`, number, current: false, uploadedAt, currentFrom }) as SheetRevision

  it('runs from its upload to the next one, and is open for the newest', () => {
    const revisions = [revision(1, '2026-11-01T00:00:00Z'), revision(2, '2026-12-01T00:00:00Z'), revision(3, '2026-12-10T00:00:00Z')]
    expect(planRevisionOf(revisions, revisions[1]!)).toEqual({
      versionId: 'v2',
      from: new Date('2026-12-01T00:00:00Z'),
      until: new Date('2026-12-10T00:00:00Z'),
    })
    expect(planRevisionOf(revisions, revisions[2]!)?.until).toBeNull()
    expect(planRevisionOf(null, null)).toBeNull()
  })

  it('runs from when it became current, not from when its draft was uploaded', () => {
    const revisions = [revision(1, '2026-11-01T00:00:00Z'), revision(2, '2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z')]
    expect(planRevisionOf(revisions, revisions[0]!)?.until).toEqual(new Date('2026-12-10T00:00:00Z'))
    expect(planRevisionOf(revisions, revisions[1]!)?.from).toEqual(new Date('2026-12-10T00:00:00Z'))
  })

  it('draws only the places read on it', () => {
    const doc = freshDocument()
    converse(named('m1', doc, '2026-11-20T00:00:00Z'))
    const shown = { versionId: 'v2', from: new Date('2026-12-01T00:00:00Z'), until: null }
    const { view } = mount(doc, { revision: shown })
    expect(view.result.current).toBeNull()
  })

  it('draws nothing and jumps nowhere until the list of revisions is known, then brings the answer once', () => {
    const doc = freshDocument()
    converse(named('m1', doc, '2026-11-20T00:00:00Z'))
    const { look, view } = mount(doc, { revision: REVISIONS_LOADING })

    expect(view.result.current).toBeNull()
    expect(look).not.toHaveBeenCalled()

    view.rerender({ enabled: true, look, revision: null, targeted: false })
    expect(view.result.current?.messageId).toBe('m1')
    expect(look).toHaveBeenCalledTimes(1)
  })

  it('tells a letter in the text which Fassung it shows, once known, and forgets it when it closes', () => {
    const doc = freshDocument()
    const shown = { versionId: 'v2', from: new Date('2026-12-01T00:00:00Z'), until: null }
    const { look, view } = mount(doc, { revision: REVISIONS_LOADING })
    expect(answersShownOn(doc)).toBeUndefined()

    view.rerender({ enabled: true, look, revision: shown, targeted: false })
    expect(answersShownOn(doc)).toBe(shown)

    view.unmount()
    expect(answersShownOn(doc)).toBeUndefined()
  })
})

describe('an answer’s letters on the plan', () => {
  const answer: AnswerOnPlan = {
    messageId: 'm1',
    rings: [],
    places: [
      { documentId: 'doc', letter: 'A', page: 1, box: [0.2, 0.2, 0.1, 0.1], point: null },
      { documentId: 'doc', letter: 'B', page: 1, box: [0.6, 0.5, 0, 0], point: [0.6, 0.5] },
    ],
  }
  const letter = (name: string) => screen.getAllByTestId('plan-answer-letter').find((one) => one.dataset.letter === name) as HTMLElement

  it('say what the answer says about their place, and light with their letter in the text', () => {
    act(() =>
      useChatStore.setState({
        currentConversation: { id: 'conv-1', messages: [{ ...answerMessage('m1', []), content: 'Die Tür :place[A]{page=1 x=0.2 y=0.2} ist zu schmal.' }] } as never,
      })
    )
    render(<AnswerPlacesLayer page={1} answer={answer} size={SHEET} />)
    expect(letter('A')).toHaveAccessibleName('A: Die Tür ist zu schmal')
    expect(letter('B')).toHaveAccessibleName('Place B, drawn on the page')
    act(() => hoverAnswerPlace('m1', 'A'))
    expect(letter('A')).toHaveAttribute('data-active')
    act(() => leaveAnswerPlace('m1', 'B'))
    expect(letter('A')).toHaveAttribute('data-active')
    act(() => leaveAnswerPlace('m1', 'A'))
    expect(letter('A')).not.toHaveAttribute('data-active')
  })

  it('stay open at a press until pressed again, also while another is looked at', () => {
    render(<AnswerPlacesLayer page={1} answer={answer} size={SHEET} />)
    const open = () => screen.getAllByTestId('plan-answer-letter').filter((one) => one.dataset.active).map((one) => one.dataset.letter)

    fireEvent.click(letter('A'))
    expect(useAnswerOnPlan.getState().pointed).toMatchObject({ letter: 'A', from: 'plan' })
    act(() => hoverAnswerPlace('m1', 'B'))
    expect(open()).toEqual(['A', 'B'])
    act(() => leaveAnswerPlace('m1', 'B'))
    expect(open()).toEqual(['A'])
    fireEvent.click(letter('A'))
    expect(open()).toEqual([])
  })
})
