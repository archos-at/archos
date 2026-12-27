import { describe, expect, it } from 'vitest'
import type { AnnotationView } from '@/lib/annotations/types'
import { markRef, pinFace } from './mark-ref'

const change = (area: string | null) => ({ number: 1_000_001, kind: 'change' as const, change: { area } as AnnotationView['change'] })

describe('how a mark is named', () => {
  it('names a change by its „△“ and room, never by the number it is stored under', () => {
    expect(pinFace(change('Top 4'))).toBe('△')
    expect(markRef(change('Top 4'))).toBe('△ Top 4')
    expect(markRef(change(null))).toBe('△')
  })

  it('names an Anmerkung by its number, one a change was found at included', () => {
    const asked = { number: 12, kind: 'defect' as const, change: change('Top 4').change }
    expect(pinFace(asked)).toBe(12)
    expect(markRef(asked)).toBe(12)
  })
})
