// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { AnnotationView } from '@/lib/annotations/types'
import { sinceLastVisit, visitDay } from './review-since'

const reply = (createdBy: string, createdAt: string) => ({ createdBy, createdAt }) as AnnotationView['replies'][number]
const item = (over: Partial<AnnotationView>) =>
  ({ status: 'open', kind: 'defect', authorKind: 'person', createdBy: 'u_anna', createdAt: '2026-12-01T09:00:00Z', replies: [], ...over }) as AnnotationView

describe('sinceLastVisit', () => {
  const before = '2026-12-01T12:00:00Z'

  it('counts what others did after the visit before this one, never the reader’s own', () => {
    const annotations = [
      item({ replies: [reply('u_anna', '2026-12-02T08:00:00Z'), reply('u_me', '2026-12-02T09:00:00Z'), reply('u_jakob', '2026-11-30T09:00:00Z')] }),
      item({ status: 'proposed', authorKind: 'agent', createdBy: 'agent', createdAt: '2026-12-03T08:00:00Z' }),
      item({ createdBy: 'u_jakob', createdAt: '2026-12-03T10:00:00Z' }),
      item({ createdBy: 'u_me', createdAt: '2026-12-03T10:00:00Z' }),
    ]
    const people = [
      { personId: 'guest_1', respondedAt: '2026-12-02T10:00:00Z' },
      { personId: 'u_jakob', respondedAt: '2026-11-20T10:00:00Z' },
    ]
    expect(sinceLastVisit(annotations, people, before, 'u_me')).toEqual({ replies: 1, responses: 1, suggestions: 1, items: 1 })
  })

  it('says nothing on a first visit or when nothing happened', () => {
    expect(sinceLastVisit([item({})], [], null, 'u_me')).toBeNull()
    expect(sinceLastVisit([item({})], [], before, 'u_me')).toBeNull()
  })
})

describe('visitDay', () => {
  it('names a weekday within the last six days, else the day', () => {
    const now = new Date('2026-12-04T10:00:00Z')
    expect(visitDay('2026-12-01T10:00:00Z', 'en-GB', now)).toEqual({ weekday: 'Tue' })
    expect(visitDay('2026-12-01T10:00:00Z', 'de-AT', now)).toEqual({ weekday: 'Di' })
    expect(visitDay('2026-11-20T10:00:00Z', 'en-GB', now)).toEqual({ day: '2026-11-20' })
  })
})
