/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { readCommaSeparated } from './comma-separated'
import { MAX_TABLE_CELLS, fitsInAPage, rowPagesOf } from './export-table'
import type { ExportedPage } from './page-export'
import { propertiesBlock, rowText } from './row-properties'
import { valueWords } from './value-words'
import { writeBlocks } from './export-blocks'
import { text } from './page-words'

const page = (key: string, title: string, body = ''): ExportedPage => ({ key, title, text: body, id: null, table: null, parent: null, folder: '', directory: [], file: new File([], key) })

const linkIn = (destination: string, label: string) =>
  destination.endsWith('.md') || destination.endsWith('.pdf') ? [{ type: 'link' as const, url: `/${destination}`, children: text(label || destination) }] : null

describe('readCommaSeparated', () => {
  it('reads quotes, commas and line breaks in a cell, and an empty table', () => {
    expect(readCommaSeparated('\uFEFFName,Notiz\r\nA,"eins, ""zwei""\nneu"\r\n\r\nB,\r\n')).toEqual([['Name', 'Notiz'], ['A', 'eins, "zwei"\nneu'], ['B', '']])
    expect(readCommaSeparated('')).toEqual([])
  })
})

describe('fitsInAPage', () => {
  it('counts cells, not rows', () => {
    const rows = (count: number, width: number) => ({ headers: Array.from({ length: width }, () => 'x'), rows: Array.from({ length: count }, () => Array.from({ length: width }, () => 'y')) })
    expect(fitsInAPage(rows(MAX_TABLE_CELLS / 10 - 1, 10))).toBe(true)
    expect(fitsInAPage(rows(MAX_TABLE_CELLS / 10, 10))).toBe(false)
    expect(fitsInAPage({ headers: ['x'], rows: [['y'.repeat(200_001)]] })).toBe(false)
  })
})

describe('rowPagesOf', () => {
  it('finds each row its own page, also when two rows share a title', () => {
    const table = { headers: ['Name', 'Datum'], rows: [['Jour fixe', '3. Mai'], ['Jour fixe', '10. Mai'], ['Ohne Seite', '']] }
    const [later, sooner] = [page('b', 'Jour fixe', '\nDatum: 10. Mai\n'), page('a', 'Jour fixe', '\nDatum: 3. Mai\n')]
    expect(rowPagesOf(table, [later, sooner])).toEqual([sooner, later, null])
  })
})

describe('rowText', () => {
  it('takes the property lines a row opens with and leaves its text', () => {
    const row = rowText('\nStatus: Offen\nPlaner: Anna, Ben\n\nStatus: steht im Text\n', ['Name', 'Status', 'Planer'])
    expect(row).toEqual({ properties: [['Status', 'Offen'], ['Planer', 'Anna, Ben']], text: '\n\nStatus: steht im Text\n' })
    expect(writeBlocks(propertiesBlock(row, linkIn))).toBe('**Status:** Offen\\\n**Planer:** Anna, Ben\n')
  })

  it('leaves a row without properties alone', () => {
    expect(rowText('Notiz: kein Feld\n', ['Status'])).toEqual({ properties: [], text: 'Notiz: kein Feld\n' })
  })
})

describe('valueWords', () => {
  it('links the pages, files and addresses a value names', () => {
    const markdown = (value: string) => writeBlocks([{ type: 'paragraph', children: valueWords(value, linkIn) }])
    expect(markdown('Haus (alt) (Haus%20(alt)%20a.md), Schule (b.md)')).toBe('[Haus (alt)](/Haus%20\\(alt\\)%20a.md), [Schule](/b.md)\n')
    expect(markdown('siehe https://example.org/a, morgen')).toBe('siehe <https://example.org/a>, morgen\n')
    expect(markdown('Ordner/Plan.pdf')).toBe('[Ordner/Plan.pdf](/Ordner/Plan.pdf)\n')
    expect(markdown('340 m² (netto)')).toBe('340 m² (netto)\n')
  })
})
