import { describe, expect, it } from 'vitest'
import type { DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import standard from '@/shared/document-design/default/design.json'
import { HOUSE_LANGUAGE, LANGUAGE_AXES } from '@/shared/document-design/compiler/language.mjs'
import { contrast } from '@/shared/document-design/compiler/color.mjs'
import { axesOf, choiceOf, withChoice, withSavedWeight } from './design-language'
import { lookDrawing } from './look-drawing'
import { chooseTypeface, letteringsFor } from './typeface-choice'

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
    expect(axesOf(lookWith(400, [400]))).toEqual(LANGUAGE_AXES.filter((axis) => axis !== 'titles'))
  })

  it('states every choice once one is made, and leaves the look it came from alone', () => {
    const design = lookWith(400, [400, 600])
    expect(withChoice(design, 'tables', 'grid').language).toEqual({ ...HOUSE_LANGUAGE, tables: 'grid' })
    expect(design.language).toBeUndefined()
  })

  it('leaves nothing behind when the other weight was only tried out', () => {
    const saved = withChoice(lookWith(600, [400, 600]), 'titles', 'strong')
    const tried = withSavedWeight(withChoice(saved, 'titles', 'quiet'), saved)
    expect(drawnWeight(tried)).toBe(400)
    expect(withSavedWeight(withChoice(tried, 'titles', 'strong'), saved)).toEqual(saved)
  })

  it('shows a light accent in a tone that reads, and keeps the colour itself for a filled table head', () => {
    const design = lookWith(400, [400, 600])
    ;(design.color.accent as { value: string }).value = '#ffe600'
    const look = lookDrawing(withChoice(withChoice(design, 'accent', 'titles'), 'tables', 'head'))
    expect(contrast(String(look.title.color), '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(look.tableHead.backgroundColor).toBe('#ffe600')
    expect(contrast(String(look.tableHead.color), '#ffe600')).toBeGreaterThanOrEqual(4.5)
    expect(look.finding.word.color).toBe('#0f0e0d')
  })
})

describe('the typeface', () => {
  it('brings its own weights when picked, so a quiet title stays quiet, and leaves the saved one on offer', () => {
    const saved = lookWith(500, [500, 700])
    const draft = structuredClone(saved)
    chooseTypeface(draft, 'Archivo', saved)
    expect(drawnWeight(withChoice(draft, 'titles', 'quiet'))).toBe(400)
    expect(letteringsFor(draft, saved)).toContain('General Sans')
    chooseTypeface(draft, 'General Sans', saved)
    expect(draft).toEqual(saved)
  })
})
