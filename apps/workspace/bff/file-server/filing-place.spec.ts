/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { folderNamed, folderNamedOrLike, folderNumbered, shareNumber, wayInProject } from './filing-place'

const named = (...names: string[]) => names.map((name) => ({ name }))
const folder = (id: string, name: string, parentId: string | null = null, path = name) => ({ id, name, parentId, path, access: 'write' as const })

describe('the folder of a project that a folder of the server means', () => {
  it.each([
    ['Pläne', ['Pläne', '02 Pläne'], 'Pläne'],
    ['pläne', ['PLÄNE'], 'PLÄNE'],
    ['Pläne', ['01 Fotos', '02 Pläne'], '02 Pläne'],
    ['02_Pläne', ['Fotos', 'Pläne'], 'Pläne'],
    ['Pläne', ['02 Pläne', '05 Pläne'], null],
    ['01 Pläne', ['02 Pläne'], null],
    ['Pläne', ['Planliste'], null],
    ['2024', ['2025', '20'], null],
  ])('„%s“ among %j is %j', (step, among, expected) => {
    expect(folderNamed(step, named(...among))?.name ?? null).toBe(expected)
  })

  it.each([
    ['02 Pläne', '02 Ausführungsplanung', true],
    ['2_Pläne', '02 Ausführungsplanung', true],
    ['00 Allgemein', '00 Büro', true],
    ['02 Pläne', '03 Statik', false],
    ['Pläne', 'Fotos', false],
  ])('„%s“ and „%s“ share a number: %s', (one, other, expected) => {
    expect(shareNumber(one, other)).toBe(expected)
  })

  it.each([
    ['04_Ausführung', ['02 Ausführungsplanung', '04 Fotos'], '02 Ausführungsplanung', null],
    ['Ausführungsplanung', ['Ausführung'], 'Ausführung', null],
    ['02 Pläne', ['02 Ausführungsplanung', '03 Statik'], null, '02 Ausführungsplanung'],
    ['Ausführung', ['02 Ausführungsplanung', '05 Ausführungsdetails'], null, null],
    ['Plan', ['Planliste'], null, null],
    ['Fotos', ['01 Einreichung'], null, null],
  ])('„%s“ among %j is %j by its name, and by its number perhaps %j', (step, among, byName, byNumber) => {
    expect([folderNamedOrLike(step, named(...among))?.name ?? null, folderNumbered(step, named(...among))?.name ?? null]).toEqual([byName, byNumber])
  })

  it('goes down step by step and names what is missing', () => {
    const folders = [folder('plans', '02 Pläne'), folder('statics', 'Statik', 'plans', '02 Pläne/Statik'), folder('other', 'Statik')]
    expect(wayInProject(['Pläne', 'Statik'], folders)).toEqual({ base: folders[1], missing: [] })
    expect(wayInProject(['Pläne', 'Statik', 'Decken', 'EG'], folders)).toEqual({ base: folders[1], missing: ['Decken', 'EG'] })
    expect(wayInProject(['Fotos'], folders)).toEqual({ base: null, missing: ['Fotos'] })
  })
})
