import { describe, expect, it } from 'vitest'
import type { DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import standard from '@/shared/document-design/default/design.json'
import { axesOf, choiceOf, withChoice } from './design-language'
import { lookDrawing } from './look-drawing'

function lookWith(weight: number, weights: readonly number[]): DesignJson {
  const design = structuredClone(standard) as unknown as DesignJson
  const heading = (design.type as Record<string, FaceSlot>).heading
  heading.weight = weight
  heading.files = Object.fromEntries(weights.map((each) => [String(each), `fonts/A-${each}.ttf`]))
  return design
}
const drawnWeight = (design: DesignJson) => lookDrawing(design).title.fontWeight

describe('the design language', () => {
  it('draws two different titles for the two choices, whatever weight the typeface came in', () => {
    for (const weight of [400, 600]) {
      const design = lookWith(weight, [400, 600])
      expect(drawnWeight(withChoice(design, 'titles', 'quiet'))).toBe(400)
      expect(drawnWeight(withChoice(design, 'titles', 'strong'))).toBe(600)
      expect(choiceOf(design, 'titles')).toBe(weight === 600 ? 'strong' : 'quiet')
    }
  })

  it('offers no choice of weight to a typeface that has one', () => {
    expect(axesOf(lookWith(400, [400]))).toEqual(['accent', 'tables', 'corners'])
  })

  it('states all four choices once one is made, and leaves the look it came from alone', () => {
    const design = lookWith(400, [400, 600])
    expect(withChoice(design, 'tables', 'grid').language).toEqual({ titles: 'quiet', accent: 'findings', tables: 'grid', corners: 'square' })
    expect(design.language).toBeUndefined()
  })
})
