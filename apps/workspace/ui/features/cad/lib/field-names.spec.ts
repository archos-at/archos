import { describe, expect, it } from 'vitest'
import { cadFields as german } from '@/i18n/dictionaries/de/cad-fields'
import { cadFields as english } from '@/i18n/dictionaries/en/cad-fields'
import { fieldWordOf, isFlagBeside, isSurface, measureOf } from './field-names'

const KNOWN = new Set(Object.keys(english))
const said = (name: string): string | null => {
  const word = fieldWordOf(name, KNOWN)
  return word && german[word]
}

const FROM_THE_PROGRAM = [
  'sideMaterial', 'sideMaterial.overridden', 'referenceMaterial', 'oppositeMaterial.overridden', 'topMaterial', 'bottomMaterial',
  'edgeSideMaterials', 'contourPen', 'fillVisibility.showOnHome', 'visibility.showOnHome', 'layerIndex', 'floorIndex', 'begCoordinate.x',
  'endCoordinate.y', 'moveVector', 'arcAngle', 'referenceLineLocation', 'polygonOutline', 'isSlanted', 'slantAngle', 'numberStr',
  'categoryAttribute', 'libPart.name', 'General_ElementID', 'General_Height', 'ModelView_LayerName', 'revealDepthFromSide',
  'someThingNobodyKnows', 'some.thing.nobodyKnows', 'Unheard_OfProperty',
]

describe('the name of a changed field', () => {
  it.each(FROM_THE_PROGRAM)('is said in words of the office, never as the program writes it: %s', (name) => {
    expect(said(name)).toBeTruthy()
    expect(said(name)).not.toMatch(/[a-z][A-Z]|[._]/)
  })

  it.each([
    ['Slab_TopElevation', 'Höhenlage'],
    ['General_ElevationToStory', 'Höhenlage'],
    ['Roof_SomeThickness', 'Dicke'],
    ['crossSectionReferenceId', 'Querschnitt'],
    ['revealDepthOffset', 'Leibungstiefe'],
    ['nodes', 'Verlauf'],
  ])('says what %s is about', (name, word) => {
    expect(said(name)).toBe(word)
  })

  it.each(['Feuerwiderstand', 'Nutzung', 'Brandschutz EG'])('stays as the office wrote it: %s', (name) => {
    expect(fieldWordOf(name, KNOWN)).toBeNull()
  })

  it('has the same words in both languages', () => {
    expect(Object.keys(german).sort()).toEqual(Object.keys(english).sort())
  })

  it('knows a surface, the switch beside it, and what is measured', () => {
    expect(isSurface(fieldWordOf('sideMaterial', KNOWN))).toBe(true)
    expect(isFlagBeside('sideMaterial.overridden')).toBe(true)
    expect(isFlagBeside('sideMaterial')).toBe(false)
    expect(measureOf(fieldWordOf('General_Height', KNOWN))).toBe('length')
    expect(measureOf(fieldWordOf('sideMaterial', KNOWN))).toBeNull()
  })
})
