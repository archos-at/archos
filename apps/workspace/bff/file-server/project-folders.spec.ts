import { describe, expect, it } from 'vitest'
import { likelyProjects } from './likely-project'
import { isNumbered, sortsProjects } from './project-folders'

const PROJECTS = ['Wohnhaus Lindengasse', 'Schulzubau Meidling', 'Haus Kogler'].map((name) => ({ id: name, name }))
const seen = (name: string) => ({ name, likely: likelyProjects(name, PROJECTS), linkedTo: [] })
const sorts = (name: string, inside: readonly string[]): boolean => sortsProjects(seen(name), inside.map(seen))

describe('a folder that holds many projects', () => {
  it.each([
    ['2024', ['Haus Kogler', 'Zubau Steiner']],
    ['Archiv', ['2018_003 Aspern', '2019_004 Haslau', 'Alt']],
    ['Archive', ['2018', '2019', '2020']],
    ['Bauten', ['2024-07 Lindengasse 12 WHA', '2025-02 Schulzubau', '2023-11 DG Neubaugasse 40', '2026-09 Kindergarten Aspern', '2026-11 Umbau Praxis Dr. Berger', 'Lindengasse 40 Studie 2022', '_Archiv']],
    ['_Alt', ['2019-01 Altprojekt', '2019-02 Altprojekt', '2019-13 Altprojekt']],
    ['01_Projekte', ['Dachausbau Huber', 'Zubau Steiner']],
    ['Laufende Projekte', ['Dachausbau Huber', 'Zubau Steiner']],
    ['Büro', ['Projekte', 'Vorlagen', 'Buchhaltung']],
    ['Bauten', ['Lindengasse', 'Zubau Meidling', 'Vorlagen', 'Diverses']],
  ])('is “%s” with %j', (name, inside) => expect(sorts(name, inside)).toBe(true))

  it.each([
    ['2024', []],
    ['2024_017 Lindengasse', ['2018_003 Aspern', '2019_004 Haslau']],
    ['2024-07 Lindengasse 12 WHA', ['03_Einreichung', '04_Ausführung', '07_Fotos']],
    ['Haus Kogler', ['01 Bescheide', '02 Pläne', '03 Statik']],
    ['Haus Kogler', ['2024-03-12 Besprechung', '2024-04-02 Besprechung', '240507 Fotos', '2024-06']],
    ['Besprechungen', ['2024-03 Besprechung', '2024-04 Besprechung', '2024-06 Besprechung']],
    ['Wohnhaus Lindengasse', ['Lindengasse Pläne', 'Lindengasse Statik']],
    ['Vorlagen', ['Briefe', 'Pläne', '2018_003 Aspern']],
    ['Buchhaltung', ['Rechnungen', 'Löhne']],
  ])('is not “%s” with %j', (name, inside) => expect(sorts(name, inside)).toBe(false))

  it('is never one that carries the number of a project itself', () => {
    expect(['2024_017 Lindengasse', '2024-07 Lindengasse', '24-07 Lindengasse'].filter((name) => !isNumbered(name))).toEqual([])
    expect(['2024', '2024-03', '2024-03-12 Besprechung', 'Projekte'].filter(isNumbered)).toEqual([])
  })
})
