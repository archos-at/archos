/**
 * @vitest-environment node
 */
import { expect, it, vi } from 'vitest'

vi.mock('@/lib/bim/filed-state', () => ({ filedStates: vi.fn() }))
vi.mock('@/lib/organizations/model-sharing', () => ({ modelSharingOn: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn() }))

const { standingOf } = await import('./model-standing')
type StandingFacts = import('./model-standing').StandingFacts

const nameOf = (userId: string | null) => (userId === 'anna' ? 'Anna Berger' : null)
const facts = (over: Partial<StandingFacts> = {}): StandingFacts => ({
  model: { pausedAt: null, pausedBy: null, copyingSince: new Date('2026-11-01T08:00:00Z') },
  newest: { createdAt: new Date('2026-12-23T12:20:00Z'), createdBy: 'anna' },
  officeCopies: true,
  sentHere: true,
  read: { status: 'ready', newerVersion: null },
  filed: { at: '2026-12-23T12:20:00.000Z', by: 'Anna Berger', copied: true },
  ...over,
})

it('says which version of a model answers: the newest copy, the earlier one while a newer is read, one put on top by hand, or none before it is read', () => {
  expect(standingOf(facts(), nameOf).answers).toEqual({ kind: 'newest' })
  expect(standingOf(facts({ read: { status: 'ready', newerVersion: 'failed' } }), nameOf).answers).toEqual({ kind: 'earlier', at: '2026-12-23T12:20:00.000Z', by: 'Anna Berger', newer: 'failed' })
  expect(standingOf(facts({ filed: { at: '2026-12-23T14:00:00.000Z', by: 'Ben Huber', copied: false } }), nameOf).answers).toEqual({ kind: 'by-hand', at: '2026-12-23T14:00:00.000Z', by: 'Ben Huber' })
  expect(standingOf(facts({ read: { status: 'pending', newerVersion: null } }), nameOf).answers).toEqual({ kind: 'not-read' })
})
