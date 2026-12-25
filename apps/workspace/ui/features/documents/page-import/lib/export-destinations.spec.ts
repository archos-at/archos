/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { destinationsOf } from './export-destinations'
import { EXPORT_FILES, FIRE, HANDBOOK, PROJECTS, SCHOOL, entriesOf } from './page-export.fixtures'
import { pageExportOf } from './page-export'

const TOP = `Bürohandbuch ${HANDBOOK}`
const DOWN = `B%C3%BCrohandbuch%20${HANDBOOK}`
const UNKNOWN = 'f1b2c3d4e5f60718293a4b5c6d7e8f99'

const find = async (written: string, directory: string[] = []) => {
  const found = destinationsOf(await pageExportOf(entriesOf(EXPORT_FILES)))(written, directory)
  return found.kind === 'page' ? found.page.title : found.kind === 'file' ? found.file.name : found
}

describe('destinationsOf', () => {
  it.each([
    ['a path from the page', `${DOWN}/Brandschutz%20(%C3%9Cbersicht%20${FIRE}.md`, [], 'Brandschutz (Übersicht'],
    ['a path written with a decomposed umlaut', `Bu%CC%88rohandbuch%20${HANDBOOK}.md`, [], 'Bürohandbuch'],
    ['a path upwards', `../${DOWN}.md`, [TOP], 'Bürohandbuch'],
    ['a place in a page', `${DOWN}.md#${SCHOOL}`, [], 'Bürohandbuch'],
    ['the shorter of a table’s two files', `${DOWN}/Projekte%20${PROJECTS}.csv`, [], 'Projekte'],
    ['a path whose folders lost their ids', `B%C3%BCrohandbuch/Untitled.png`, [], 'Untitled.png'],
    ['an address of a page that is in the export', `https://www.notion.so/buero/Schulbau-${SCHOOL}?pvs=4`, [], 'Schulbau'],
  ])('finds %s', async (_, written, directory, title) => {
    expect(await find(written, directory)).toBe(title)
  })

  it('leaves an address outside the export where it leads', async () => {
    expect(await find(`https://www.notion.so/Fremd-${UNKNOWN}`)).toEqual({ kind: 'web', url: `https://www.notion.so/Fremd-${UNKNOWN}` })
    expect(await find(`${DOWN}/Fremd%20${UNKNOWN}.md`)).toEqual({ kind: 'web', url: `https://www.notion.so/${UNKNOWN}` })
    expect(await find('mailto:buero@example.org')).toEqual({ kind: 'web', url: 'mailto:buero@example.org' })
  })

  it('names what is missing, and follows no other kind of address', async () => {
    expect(await find(`${DOWN}/Statik.pdf`)).toEqual({ kind: 'gone', name: 'Statik.pdf' })
    expect(await find('../../../etc/passwd', [TOP])).toEqual({ kind: 'gone', name: 'passwd' })
    expect(await find('javascript:alert(1)')).toMatchObject({ kind: 'gone' })
    expect(await find('data:text/html,x')).toMatchObject({ kind: 'gone' })
    expect(await find('#abschnitt')).toEqual({ kind: 'here' })
  })
})
