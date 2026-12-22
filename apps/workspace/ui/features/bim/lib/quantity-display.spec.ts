// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { BimUnits } from '@/lib/bim/types'
import { formatQuantity, isBaseQuantities, quantityDimension } from './quantity-display'

const units: BimUnits = { length: { symbol: 'mm', siScale: 0.001 }, area: { symbol: 'm²', siScale: 1 }, volume: { symbol: 'm³', siScale: 1 } }

describe('formatQuantity', () => {
  it('writes each quantity in the unit its dimension has in the model', () => {
    expect(formatQuantity('Width', 470, units, 'de')).toBe('470 mm')
    expect(formatQuantity('GrossArea', 146.19905625, units, 'de')).toBe('146,20 m²')
    expect(formatQuantity('GrossVolume', 68.7135564, units, 'de')).toBe('68,71 m³')
    expect(formatQuantity('Perimeter', 51070, units, 'en')).toBe('51,070 mm')
  })

  it('keeps a quantity of unknown kind as the file states it, without a unit', () => {
    expect(quantityDimension('Count')).toBeNull()
    expect(formatQuantity('Count', 3, units, 'de')).toBe('3')
    expect(formatQuantity('Width', 1.234567, null, 'de')).toBe('1,23')
  })
})

describe('isBaseQuantities', () => {
  it('knows the standard set under either spelling, and nothing a vendor named', () => {
    expect(isBaseQuantities('BaseQuantities')).toBe(true)
    expect(isBaseQuantities('Qto_SlabBaseQuantities')).toBe(true)
    expect(isBaseQuantities('ArchiCADQuantities')).toBe(false)
  })
})
