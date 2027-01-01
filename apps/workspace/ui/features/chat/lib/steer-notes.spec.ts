import { describe, expect, it } from 'vitest'
import { initialTurnView, withSentSteer, withSteerForLater, withSteerWithdrawing, type TurnView } from '@/lib/turns/turn-fold'
import { steerNotesOf, waitingNotesOf } from './steer-notes'

const running = withSentSteer(initialTurnView('t', 'c'), 's1', 'die Treppe')
const states = (view: TurnView, { answering = false, offline = false } = {}) =>
  waitingNotesOf(view, { answering, offline }).map(({ state }) => state)

describe('what becomes of a note to a running answer', () => {
  it('is read before the next step while the work goes on', () => {
    expect(waitingNotesOf(running, { answering: false, offline: false })).toEqual([{ id: 's1', text: 'die Treppe', state: 'before-next-step' }])
  })

  it('comes next once the answer is being written, or when the turn takes no more notes', () => {
    expect(states(running, { answering: true })).toEqual(['next-question'])
    expect(states(withSteerForLater(running, 's1'))).toEqual(['next-question'])
  })

  it('says that it has not gone out while the connection is away', () => {
    expect(states(running, { offline: true })).toEqual(['unsent'])
  })

  it('keeps its place while its writer waits to have it back', () => {
    expect(waitingNotesOf(withSteerWithdrawing(running, 's1'), { answering: false, offline: false })).toEqual([
      { id: 's1', text: 'die Treppe', state: 'before-next-step', withdrawing: true },
    ])
  })

  it('no longer waits once it was read', () => {
    expect(states({ ...running, steers: { s1: { text: 'die Treppe', round: 2 } } })).toEqual([])
  })

  it('stands in the thread as it was stored, read or not, also when a stop has closed every step', () => {
    const step = (id: string, round?: string) => ({
      id, userMessageId: 't', timestamp: '', isComplete: true, kind: 'status' as const, slot: 'steer', turnEvent: { key: 'k', values: { text: id, ...(round && { round }) } },
    })
    expect(steerNotesOf([step('a', '2'), { ...step('x', '2'), slot: 'plan' }, step('b')])).toEqual([
      { id: 'a', text: 'a', read: true },
      { id: 'b', text: 'b', read: false },
    ])
  })
})
