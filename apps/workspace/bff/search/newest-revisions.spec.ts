/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import type { NewestRevision } from '@/lib/documents/revision-links'

vi.mock('@/lib/documents/revision-links-loader', () => ({ loadRevisionLinks: vi.fn() }))

import { newestStateFirst } from './newest-revisions'

const hit = (id: string, of?: string, steps = 1, standing: NewestRevision['standing'] = 'open') => ({
  id,
  newest: of ? { id: of, filename: `${of}.pdf`, index: null, standing, steps } : null,
})
const order = (hits: Parameters<typeof newestStateFirst>[0]) => newestStateFirst(hits).map(({ id }) => id)

describe('the states of one sheet among the hits', () => {
  it('stand together where the best one ranked, the newest first', () => {
    expect(order([hit('other'), hit('b', 'c', 1), hit('last'), hit('a', 'c', 2), hit('c')])).toEqual(['other', 'c', 'b', 'a', 'last'])
  })

  it('keep their order when the newest is not among the hits', () => {
    expect(order([hit('a', 'c', 2), hit('x'), hit('b', 'c', 1)])).toEqual(['b', 'a', 'x'])
  })

  it('are not put together by a pair that is only unclear', () => {
    expect(order([hit('a', 'b', 1, 'unclear'), hit('x'), hit('b')])).toEqual(['a', 'x', 'b'])
  })
})
