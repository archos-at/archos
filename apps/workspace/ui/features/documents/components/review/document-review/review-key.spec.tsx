import { describe, expect, it } from 'vitest'
import { keyPeople } from './review-key'
import type { AnnotationView } from '@/lib/annotations/types'

const mark = (createdBy: string, createdByName: string | null, authorKind: AnnotationView['authorKind'] = 'person') =>
  ({ createdBy, createdByName, authorKind }) as AnnotationView

describe('keyPeople', () => {
  it('lists each person once, in the order they first raised a mark, and leaves the agent out', () => {
    const people = keyPeople([mark('u1', 'Miriam Hofer'), mark('a1', null, 'agent'), mark('u2', 'Anna Berger'), mark('u1', 'Miriam Hofer')])
    expect(people).toEqual([
      { userId: 'u1', name: 'Miriam Hofer' },
      { userId: 'u2', name: 'Anna Berger' },
    ])
  })

  it('names everyone in the review with what they do, their trade first', () => {
    const round = {
      id: 'r1',
      people: [
        { personId: 'u1', name: 'Miriam Hofer', role: 'reviews' as const, label: null, external: false, response: null, responseNote: null, respondedAt: null },
        { personId: 'guest_j', name: 'Jakob Huber', role: 'responds' as const, label: 'Structural', external: true, response: null, responseNote: null, respondedAt: null },
      ],
    }
    expect(keyPeople([mark('u9', 'Someone')], round)).toEqual([
      { userId: 'u1', name: 'Miriam Hofer', does: { role: 'reviews' } },
      { userId: 'guest_j', name: 'Jakob Huber', does: { label: 'Structural' } },
    ])
  })
})
