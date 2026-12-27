/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { EXPORT_FILES, FIRE, HANDBOOK, HOUSE, PROJECTS, SCHOOL, entriesOf } from './page-export.fixtures'
import { pageExportOf, type PageExport } from './page-export'

const shapeOf = ({ pages }: PageExport) => {
  const titles = new Map(pages.map(({ key, title }) => [key, title]))
  return pages.map(({ title, folder, parent }) => ({ title, folder, parent: parent && titles.get(parent) }))
}

describe('pageExportOf', () => {
  it('nests the pages as their folders do, without an id in any name', async () => {
    const exported = await pageExportOf(entriesOf(EXPORT_FILES))
    expect(shapeOf(exported)).toEqual([
      { title: 'Bürohandbuch', folder: '', parent: null },
      { title: 'Brandschutz (Übersicht', folder: 'Bürohandbuch', parent: 'Bürohandbuch' },
      { title: 'Projekte', folder: 'Bürohandbuch', parent: 'Bürohandbuch' },
      { title: 'Schulbau', folder: 'Bürohandbuch/Projekte', parent: 'Projekte' },
      { title: 'Wohnhaus', folder: 'Bürohandbuch/Projekte', parent: 'Projekte' },
    ])
    expect(exported.files.map(({ name, folder }) => ({ name, folder }))).toEqual([
      { name: 'Untitled.png', folder: 'Bürohandbuch' },
      { name: 'Lageplan.pdf', folder: 'Bürohandbuch' },
    ])
  })

  it('reads one table from the two files a database is written as', async () => {
    const { pages, aliases } = await pageExportOf(entriesOf(EXPORT_FILES))
    const [table] = pages.filter((page) => page.table)
    expect(table?.table).toEqual({ headers: ['Name', 'Status', 'Fläche'], rows: [['Schulbau', 'Offen', '1.200 m²'], ['Wohnhaus', 'Fertig', '340 m²']] })
    expect(aliases.get(`Bürohandbuch ${HANDBOOK}/Projekte ${PROJECTS}.csv`)).toBe(table?.key)
  })

  it('reads quotes, commas and line breaks in a cell, drops empty rows, and takes an empty table', async () => {
    const { pages } = await pageExportOf(
      entriesOf({
        [`Projekte ${PROJECTS}.csv`]: '\uFEFFName,Notiz\r\nA,"eins, ""zwei""\r\nneu"\r\n\r\n,\r\nB,\r\n',
        [`Termine ${SCHOOL}.csv`]: '',
      })
    )
    expect(pages.map(({ table }) => table)).toEqual([
      { headers: ['Name', 'Notiz'], rows: [['A', 'eins, "zwei"\nneu'], ['B', '']] },
      { headers: [], rows: [] },
    ])
  })

  it('leaves out the folder that only wraps the export', async () => {
    const wrapped = Object.fromEntries(Object.entries(EXPORT_FILES).map(([path, text]) => [`Private & Shared/${path}`, text]))
    expect(shapeOf(await pageExportOf(entriesOf(wrapped)))).toEqual(shapeOf(await pageExportOf(entriesOf(EXPORT_FILES))))
  })

  it('finds the page of a folder that carries no id, by what the page links to', async () => {
    const exported = await pageExportOf(
      entriesOf({
        [`Notizen ${FIRE}.md`]: '# Notizen\n',
        [`Notizen ${SCHOOL}.md`]: `# Notizen\n\n[Termin](Notizen/Termin%20${HOUSE}.md)\n`,
        [`Notizen/Termin ${HOUSE}.md`]: '# Termin\n',
      })
    )
    expect(exported.pages.find(({ title }) => title === 'Termin')?.parent).toBe(`Notizen ${SCHOOL}.md`)
  })

  it('takes the whole title from the heading a long file name was cut from', async () => {
    const title = 'Protokoll: Baubesprechung / Rohbau Bauteil A und B, 3. Obergeschoss'
    const { pages } = await pageExportOf(entriesOf({ [`Protokoll Baubesprechung Rohbau Bauteil A und B ${FIRE}.md`]: `# ${title}\n\nText\n` }))
    expect(pages[0]).toMatchObject({ title, text: '\nText\n' })
  })

  it('keeps a first heading that is not the title', async () => {
    const { pages } = await pageExportOf(entriesOf({ [`Notizen ${FIRE}.md`]: '# Einleitung\n\nText\n' }))
    expect(pages[0]).toMatchObject({ title: 'Notizen', text: '# Einleitung\n\nText\n' })
  })

  it('gives two folders beside each other two names, and stops nesting where folders do', async () => {
    const twins = await pageExportOf(
      entriesOf({
        [`Notiz ${FIRE}.md`]: '# Notiz\n',
        [`Notiz ${FIRE}/a.txt`]: 'a',
        [`Notiz ${SCHOOL}.md`]: '# Notiz\n',
        [`Notiz ${SCHOOL}/b.txt`]: 'b',
      })
    )
    expect(twins.files.map(({ folder }) => folder)).toEqual(['Notiz', 'Notiz 2'])
    const flat = await pageExportOf(entriesOf(EXPORT_FILES), { targetDepth: 11 })
    expect(new Set(flat.pages.map(({ folder }) => folder))).toEqual(new Set(['', 'Bürohandbuch']))
    expect(shapeOf(flat).find(({ title }) => title === 'Schulbau')?.parent).toBe('Projekte')
  })
})
