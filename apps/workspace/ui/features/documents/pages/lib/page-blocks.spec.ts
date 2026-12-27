import { describe, expect, it } from 'vitest'
import { pages as german } from '@/i18n/dictionaries/de/pages'
import { pages as english } from '@/i18n/dictionaries/en/pages'
import { blocksOffered, matchesBlock, type BlockId } from './page-blocks'

const LETTERS_IN_A_MENU_ROW = 52

type Asked = [id: BlockId, english: string[], german: string[]]

const ASKED: Asked[] = [
  ['heading1', ['heading', 'h1', 'title'], ['Überschrift', 'ueberschrift', 'Titel']],
  ['heading2', ['heading 2', 'h2'], []],
  ['bulletList', ['bullet', 'list'], ['Aufzählung', 'Liste', 'Punkte']],
  ['orderedList', ['number', 'numbered list', 'ordered'], ['Nummerierung', 'Nummern']],
  ['taskList', ['to-do', 'todo', 'task', 'checkbox', 'checklist'], ['Haken', 'Aufgabe', 'Kästchen']],
  ['toggle', ['toggle', 'collapse'], ['aufklappen']],
  ['quote', ['quote'], ['Zitat']],
  ['callout', ['callout', 'note'], ['Hinweis', 'Warnung']],
  ['divider', ['divider', 'line'], ['Linie', 'Trennlinie']],
  ['table', ['table'], ['Tabelle']],
  ['columns', ['columns', '2 columns'], ['Spalten']],
  ['columns3', ['3 columns'], ['drei Spalten']],
  ['contents', ['toc', 'outline'], ['Inhalt']],
  ['image', ['image', 'picture', 'photo'], ['Bild', 'Foto']],
  ['sketch', ['sketch', 'draw', 'pen'], ['Skizze', 'zeichnen', 'Stift', 'Freihand']],
  ['code', ['code'], []],
  ['subpage', ['page'], ['Seite', 'Unterseite']],
  ['date', ['date', 'today'], ['Datum', 'heute']],
  ['file', ['file', 'pdf', 'embed'], ['Datei', 'Plan']],
  ['link', ['link', 'mention'], ['verlinken']],
  ['formula', ['math', 'equation'], ['Formel']],
]

describe.each([
  { language: 'German', blocks: german.blocks, asked: ASKED.map(([id, inEnglish, inGerman]) => ({ id, words: [...inEnglish, ...inGerman] })) },
  { language: 'English', blocks: english.blocks, asked: ASKED.map(([id, words]) => ({ id, words })) },
])('the block menu in $language', ({ blocks, asked }) => {
  it.each(Object.entries(blocks))('has room for the name and the hint of %s', (_block, { name, hint }) => {
    expect(`${name}${hint}`.length).toBeLessThanOrEqual(LETTERS_IN_A_MENU_ROW)
  })

  it.each(asked)('offers $id first for the words people look for it with', ({ id, words }) => {
    const offered = blocksOffered({ inProject: true, insideColumns: false, inLineOnly: false }).flatMap(({ ids }) => ids)
    const first = (query: string) => offered.find((block) => matchesBlock(query, [blocks[block].name, blocks[block].words]))
    expect(words.map((query) => [query, first(query)])).toEqual(words.map((query) => [query, id]))
  })
})
