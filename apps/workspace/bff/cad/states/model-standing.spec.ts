/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/bim/filed-state', () => ({ filedStates: vi.fn() }))
vi.mock('@/lib/organizations/model-sharing', () => ({ modelSharingOn: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn() }))

const { standingOf } = await import('./model-standing')
type StandingFacts = import('./model-standing').StandingFacts

const NAMES: Record<string, string> = { anna: 'Anna Berger', ben: 'Ben Huber' }
const nameOf = (userId: string | null) => (userId ? (NAMES[userId] ?? null) : null)

const facts = (over: Partial<StandingFacts> = {}): StandingFacts => ({
  model: { pausedAt: null, pausedBy: null, copyingSince: new Date('2026-11-01T08:00:00Z') },
  newest: { createdAt: new Date('2026-12-23T12:20:00Z'), createdBy: 'anna' },
  officeCopies: true,
  sentHere: true,
  read: { status: 'ready', newerVersion: null },
  filed: { at: '2026-12-23T12:20:00.000Z', by: 'Anna Berger', copied: true },
  ...over,
})

describe('the standing of a model copy', () => {
  it('names the newest copy, when copying went on, and answers from the newest when the file holds it', () => {
    expect(standingOf(facts(), nameOf)).toEqual({
      newest: { at: '2026-12-23T12:20:00.000Z', by: 'Anna Berger' },
      copying: { kind: 'on', since: '2026-11-01T08:00:00.000Z' },
      answers: { kind: 'newest' },
    })
  })

  it('says who switched copying off and when, and the office switch above that', () => {
    const paused = facts({ model: { pausedAt: new Date('2026-12-23T13:51:00Z'), pausedBy: 'ben', copyingSince: new Date('2026-11-01') } })
    expect(standingOf(paused, nameOf).copying).toEqual({ kind: 'paused', since: '2026-12-23T13:51:00.000Z', by: 'Ben Huber' })
    expect(standingOf({ ...paused, officeCopies: false }, nameOf).copying).toEqual({ kind: 'office-off' })
  })

  it('says nothing new comes where no link sends the model, whether switched on or off, below the office switch', () => {
    expect(standingOf(facts({ sentHere: false }), nameOf).copying).toEqual({ kind: 'not-sent' })
    const paused = facts({ sentHere: false, model: { pausedAt: new Date('2026-12-23T13:51:00Z'), pausedBy: 'ben', copyingSince: new Date('2026-11-01') } })
    expect(standingOf(paused, nameOf).copying).toEqual({ kind: 'not-sent' })
    expect(standingOf({ ...paused, officeCopies: false }, nameOf).copying).toEqual({ kind: 'office-off' })
  })

  it('answers from the earlier version while a newer one is read or could not be', () => {
    for (const newer of ['reading', 'failed'] as const) {
      expect(standingOf(facts({ read: { status: 'ready', newerVersion: newer } }), nameOf).answers).toEqual({
        kind: 'earlier',
        at: '2026-12-23T12:20:00.000Z',
        by: 'Anna Berger',
        newer,
      })
    }
  })

  it('says a version put on top by hand is what answers read, not the copy', () => {
    const byHand = facts({ filed: { at: '2026-12-23T14:00:00.000Z', by: 'Ben Huber', copied: false } })
    expect(standingOf(byHand, nameOf).answers).toEqual({ kind: 'by-hand', at: '2026-12-23T14:00:00.000Z', by: 'Ben Huber' })
  })

  it('answers from nothing until the model is read, and names no copy that never came', () => {
    expect(standingOf(facts({ read: { status: 'pending', newerVersion: null } }), nameOf).answers).toEqual({ kind: 'not-read' })
    expect(standingOf(facts({ read: null, filed: null, newest: null }), nameOf)).toMatchObject({ newest: null, answers: { kind: 'not-read' } })
  })
})
