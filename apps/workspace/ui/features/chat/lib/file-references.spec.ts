import { describe, expect, it } from 'vitest'
import {
  fileNameFromHref,
  fileNamesPresentIn,
  fileReferenceHref,
} from './file-references'

describe('fileNamesPresentIn', () => {
  const owned = ['pd8280-2.pdf', 'Wien-Lacknergasse-Grundrisse-floorplans.pdf', 'Statik.pdf']

  it('returns only the names the body actually writes', () => {
    const body = 'Zuerst pd8280-2.pdf, danach Wien-Lacknergasse-Grundrisse-floorplans.pdf.'
    expect(fileNamesPresentIn(body, owned)).toEqual([
      'Wien-Lacknergasse-Grundrisse-floorplans.pdf',
      'pd8280-2.pdf',
    ])
  })

  it('sorts longest first, so the longer name claims the text', () => {
    const both = ['Plan.pdf', 'Grundriss Plan.pdf']
    expect(fileNamesPresentIn('Siehe Grundriss Plan.pdf.', both)).toEqual([
      'Grundriss Plan.pdf',
      'Plan.pdf',
    ])
  })

  it('names nothing when the reader owns nothing the body mentions', () => {
    expect(fileNamesPresentIn('Siehe Konzept.pdf.', owned)).toEqual([])
  })
})

describe('the href a reference travels as', () => {
  it('round-trips a name', () => {
    const name = 'Wien Lacknergasse, Schnitt #2.pdf'
    expect(fileNameFromHref(fileReferenceHref(name))).toBe(name)
  })

  it('is not confused with a citation anchor or a heading link', () => {
    expect(fileNameFromHref('#answer-source-msg-1-3')).toBeNull()
    expect(fileNameFromHref('#gebaeudeklassen')).toBeNull()
  })
})
