import { describe, expect, it } from 'vitest'
import { sortsProjects } from './project-folders'

describe('a folder that only sorts projects', () => {
  it.each([
    ['2024', ['Haus Kogler', 'Zubau Steiner']],
    ['Archiv', ['2018_003 Aspern', '2019_004 Haslau', 'Alt']],
    ['Archive', ['2018', '2019', '2020']],
  ])('is “%s”', (name, inside) => expect(sortsProjects(name, inside)).toBe(true))

  it.each([
    ['2024', []],
    ['2024_017 Lindengasse', ['2018_003 Aspern', '2019_004 Haslau']],
    ['Haus Kogler', ['01 Bescheide', '02 Pläne', '03 Statik']],
    ['Haus Kogler', ['2024-03-12 Besprechung', '2024-04-02 Besprechung', '240507 Fotos', '2024-06']],
    ['Vorlagen', ['Briefe', 'Pläne', '2018_003 Aspern']],
    ['Buchhaltung', ['Rechnungen', 'Löhne']],
  ])('is not “%s” with %j', (name, inside) => expect(sortsProjects(name, inside)).toBe(false))
})
