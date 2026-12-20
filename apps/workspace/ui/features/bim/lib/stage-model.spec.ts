/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { BimModelSummary } from '@/lib/bim/types'
import {
  formatLevelElevation,
  levelElevation,
  pickStageModel,
  stageLevels,
} from './stage-model'

function summary(storeys: BimModelSummary['storeys']): BimModelSummary {
  return { storeys } as unknown as BimModelSummary
}

function storey(name: string | null, elevation: number | null, elementCount = 0) {
  return { globalId: null, expressId: 1, name, elevation, elementCount }
}

describe('stageLevels', () => {
  it('puts the top floor at the top, the way a section is drawn', () => {
    const levels = stageLevels(
      summary([storey('Erdgeschoss', 0), storey('Dachgeschoss', 6.4), storey('Keller', -2.8)])
    )
    expect(levels.map((level) => level.name)).toEqual(['Dachgeschoss', 'Erdgeschoss', 'Keller'])
  })

  it('sorts a storey with no elevation last rather than treating it as ground level', () => {
    const levels = stageLevels(summary([storey('Zwischenebene', null), storey('Keller', -2.8)]))
    expect(levels.map((level) => level.name)).toEqual(['Keller', 'Zwischenebene'])
  })

  it('drops storeys the export left unnamed, which cannot be addressed in a link', () => {
    const levels = stageLevels(summary([storey(null, 0), storey('   ', 3), storey('EG', 0)]))
    expect(levels.map((level) => level.name)).toEqual(['EG'])
  })
})

describe('levelElevation', () => {
  const model = summary([storey('EG', 0), storey('OG1', 3.2)])

  it('finds the height a cut should default to', () => {
    expect(levelElevation(model, 'OG1')).toBe(3.2)
  })
})

describe('pickStageModel', () => {
  const models = [
    { filename: 'Haus-A.ifc', status: 'ready', updatedAt: '2026-01-01T00:00:00.000Z' },
    { filename: 'Haus-B.ifc', status: 'ready', updatedAt: '2026-03-01T00:00:00.000Z' },
    { filename: 'Haus-C.ifc', status: 'extracting', updatedAt: '2026-06-01T00:00:00.000Z' },
  ]

  it('opens the model a link names', () => {
    expect(pickStageModel(models, 'Haus-A.ifc')?.filename).toBe('Haus-A.ifc')
  })

  it('matches case-insensitively, because a link is typed as often as it is copied', () => {
    expect(pickStageModel(models, 'haus-b.IFC')?.filename).toBe('Haus-B.ifc')
  })

  it('still resolves after the upload was renamed around the name in the link', () => {
    const renamed = [{ filename: 'Haus-A (final).ifc', status: 'ready', updatedAt: 'x' }]
    expect(pickStageModel(renamed, 'Haus-A')?.filename).toBe('Haus-A (final).ifc')
  })

  it('defaults to the newest READY model, not the newest model', () => {
    expect(pickStageModel(models, null)?.filename).toBe('Haus-B.ifc')
  })

  it('falls back to the newest of anything when nothing is ready yet', () => {
    const pending = [
      { filename: 'a.ifc', status: 'extracting', updatedAt: '2026-01-01' },
      { filename: 'b.ifc', status: 'failed', updatedAt: '2026-02-01' },
    ]
    expect(pickStageModel(pending, null)?.filename).toBe('b.ifc')
  })

  it('falls back rather than returning nothing when the link names a stranger', () => {
    expect(pickStageModel(models, 'nope.ifc')?.filename).toBe('Haus-B.ifc')
  })
})

describe('formatLevelElevation', () => {
  it('signs the number, which is the only thing the list is scanned for', () => {
    expect(formatLevelElevation(3.2, 'en-GB')).toBe('+3.20')
    expect(formatLevelElevation(3.2, 'de-AT')).toBe('+3,20')
    expect(formatLevelElevation(-2.8, 'en-GB')).toBe('−2.80')
  })

  it('rounds to centimetres — a millimetre in a level list is noise', () => {
    expect(formatLevelElevation(3.2049, 'en-GB')).toBe('+3.20')
  })
})
