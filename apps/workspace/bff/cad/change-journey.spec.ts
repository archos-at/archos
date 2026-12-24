import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ getDb: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn() }))
vi.mock('./change-repository', () => ({ findChange: vi.fn() }))
vi.mock('./journey', () => ({ captureCadStep: vi.fn(), noteCadStep: vi.fn() }))

import type { CadChange } from '@/lib/db/schema/cad'
import { stepsOfSettled } from './change-journey'

const row = { guid: null, field: null } as unknown as CadChange['changes'][number]
const settled = (over: Partial<CadChange>) =>
  ({ status: 'applied', revertOf: null, outcome: null, changes: [row, row], ...over }) as Pick<CadChange, 'status' | 'revertOf' | 'outcome' | 'changes'>

describe('what an answer about a change says of it', () => {
  it('an applied change was applied and read back', () => {
    expect(stepsOfSettled(settled({ outcome: { verified: 2, unverified: 1, alsoChanged: [row] } }))).toEqual([
      ['cad_change_applied', { rows: 2, also_changed: 1 }],
      ['cad_change_read_back', { confirmed: 2, unconfirmed: 1 }],
    ])
  })

  it('an applied change that takes another back took it back', () => {
    expect(stepsOfSettled(settled({ revertOf: 'change-1' }))).toEqual([['cad_change_taken_back', { by: 'written' }]])
  })

  it('a change the program did not take was refused, and says whether its card is open again', () => {
    const error = { code: 'timeout', message: 'x', changed: 'none' } as const
    expect(stepsOfSettled(settled({ status: 'previewed', outcome: { error } }))).toEqual([['cad_change_refused', { code: 'timeout', changed: 'none', card_open: true }]])
    expect(stepsOfSettled(settled({ status: 'unknown', outcome: { error: { ...error, code: 'internal', changed: 'unknown' } } }))).toEqual([
      ['cad_change_refused', { code: 'internal', changed: 'unknown', card_open: false }],
    ])
  })

  it('a change still being written says nothing yet', () => {
    expect(stepsOfSettled(settled({ status: 'applying' }))).toEqual([])
  })
})
