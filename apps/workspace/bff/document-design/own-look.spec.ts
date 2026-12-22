// @disk-inputs: shared/document-design/default/**
/**
 * @vitest-environment node
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HOUSE_LANGUAGE } from '@/shared/document-design/compiler/language.mjs'
import type { DesignJson } from './compile'
import { ownLook, ownWords } from './own-look'
import { folderOfSource } from './stored'

const DEFAULT_DIR = join(process.cwd(), 'shared', 'document-design', 'default')
const house = await readFile(join(DEFAULT_DIR, 'README.md'), 'utf8')
const design = JSON.parse(await readFile(join(DEFAULT_DIR, 'design.json'), 'utf8')) as DesignJson
const manifest = await readFile(join(DEFAULT_DIR, 'manifest.json'))
const source = (readme: string, extra: DesignJson = {}) => ({ design: { ...design, name: 'Atelier Nord', ...extra }, readme, files: new Map() })
const served = async (readme: string, extra?: DesignJson) => {
  const folder = folderOfSource('id', extra ? source(readme, extra) : await ownLook(source(readme)), new Map([['manifest.json', manifest]]), null)
  return { words: folder.words, rules: Buffer.from(folder.files.get('README.md') as Uint8Array).toString('utf8') }
}

describe('an office’s design language', () => {
  it('starts from the house’s choices and never from the house’s words', async () => {
    const look = await ownLook(source(house))
    expect(look.design.language).toEqual(HOUSE_LANGUAGE)
    expect(look.readme).toBe('')
  })

  it('keeps what an office added to the house’s rulebook, and every word of its own', async () => {
    const own = '## Our logo\n\nIt stands top right.'
    expect(await ownWords(`${house.trimEnd()}\n\n${own}\n`)).toBe(own)
    expect(await ownWords('Titles in lower case.')).toBe('Titles in lower case.')
  })

  it('keeps the choices an office made', async () => {
    const language = { titles: 'strong', accent: 'titles', tables: 'grid', corners: 'round' }
    expect((await ownLook(source('', { language }))).design.language).toEqual(language)
  })

  it('serves a file the choices and the words as one set of rules, and the editor the words alone', async () => {
    const { words, rules } = await served('Titles in lower case.')
    expect(words).toBe('Titles in lower case.')
    expect(rules).toContain('# How Atelier Nord designs')
    expect(rules).toContain('Titles in lower case.')
    expect(rules).toContain('Bars start at zero')
  })

  it('serves a look saved before there were choices exactly as it was', async () => {
    expect((await served(house, {})).rules).toBe(house)
  })
})
