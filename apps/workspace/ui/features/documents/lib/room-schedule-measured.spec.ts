import { describe, expect, it } from 'vitest'
import type { ComparedRoom } from '@/lib/documents/room-schedule-compare-wire'
import { areaNote, deviations } from './room-schedule-findings'

const t = (key: string, values?: Record<string, string | number>) => `${key} ${JSON.stringify(values ?? {})}`

const compared = (area: ComparedRoom['checks']['area'], provenance: 'vector_verified' | 'vector_estimated'): ComparedRoom => ({
  status: area === 'differs' ? 'differs' : area === 'matches' ? 'matches' : 'undecided',
  matched_by: 'number',
  checks: { number: 'matches', name: 'matches', area, finish: 'not_compared' },
  area_difference: 0.1,
  plan: {
    source: 'doc_1',
    page: 1,
    box: [0.1, 0.1, 0.05, 0.02],
    number: '0.05',
    name: 'Hall',
    area: null,
    area_text: null,
    finish: null,
    lines: ['0.05 Hall'],
    measured: { value: 18.1, low: 17.8, high: 18.4, provenance, scale_ratio: 100 },
  },
  row: { row: 4, sheet: null, page: null, number: '0.05', name: 'Hall', area: 18, area_text: '18,00', finish: null },
})

describe('a room whose stamp prints no area', () => {
  it('shows the area measured from its walls with its interval, and why an estimated scale decides nothing', () => {
    expect(areaNote(t, 'en', compared('undecided', 'vector_estimated'))).toBe(
      'room.areaMeasuredEstimated {"area":"18.10 m² ± 0.30 m²"}'
    )
  })

  it('keeps or flags it against the schedule at a confirmed scale', () => {
    expect(areaNote(t, 'en', compared('matches', 'vector_verified'))).toBe('room.areaMeasuredKept {"area":"18.10 m² ± 0.30 m²"}')
    expect(deviations(t, 'en', compared('differs', 'vector_verified'))).toEqual([
      'finding.areaMeasured {"plan":"18.10 m² ± 0.30 m²","schedule":"18.00 m²"}',
    ])
  })
})
