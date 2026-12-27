// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/base-knowledge/text-guard', () => ({ heldAmong: vi.fn() }))
vi.mock('./facets-repository', () => ({ upsertSearchFacets: vi.fn(async (_org: string, rows: readonly unknown[]) => rows.length) }))
vi.mock('./replaced-facts', () => ({ replacedFactsOf: vi.fn(async () => new Map()) }))

import { heldAmong } from '@/lib/base-knowledge/text-guard'
import { upsertSearchFacets } from './facets-repository'
import { projectReadings } from './facets-projector'
import { replacedFactsOf } from './replaced-facts'

const reading = (documentId: string) => ({ documentId, metadata: { summary: 'Was der Text sagt' }, superseded: false })

beforeEach(() => {
  vi.mocked(heldAmong).mockReset()
})

describe('projecting readings into search rows', () => {
  it('writes no row for a base-knowledge copy whose text is held, and every other row', async () => {
    vi.mocked(heldAmong).mockResolvedValue(new Set(['held']))
    await projectReadings('org-1', [reading('held'), reading('open')])
    const rows = vi.mocked(upsertSearchFacets).mock.calls[0]?.[1] ?? []
    expect(rows.map((row) => row.documentId)).toEqual(['open'])
    expect(heldAmong).toHaveBeenCalledWith('org-1', ['held', 'open'])
  })
  it('writes what a document changed against the one it replaces', async () => {
    const units = (value: string) => ({ key: 'units' as const, value, unit: null, page: 1, quote: null })
    const dossier = { documentType: null, title: null, summary: null, parties: [], dates: [], place: null, facts: [units('14')] }
    vi.mocked(heldAmong).mockResolvedValue(new Set())
    vi.mocked(replacedFactsOf).mockResolvedValue(new Map([['newer', [units('12')]]]))
    await projectReadings('org-1', [{ documentId: 'newer', metadata: { dossier }, superseded: false }])
    expect(vi.mocked(upsertSearchFacets).mock.lastCall?.[1][0].changedFacts).toEqual([{ key: 'units', before: '12', after: '14', page: 1 }])
  })
})
