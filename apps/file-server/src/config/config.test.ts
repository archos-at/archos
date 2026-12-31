import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { configPath, isHidden, nameOf, readConfig, withFolder, withFolders, withHidden, writeConfig } from './config.ts'
import { dataFolder, type Machine } from './data-folder.ts'
import { PRODUCT_NAME } from './product.ts'
import { languageOfBrowser, languageOfSystem } from './language.ts'

const root = mkdtempSync(join(tmpdir(), 'file-server-config-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
for (const path of ['a/Projekte/Pläne', 'b/Projekte', 'c']) mkdirSync(join(root, path), { recursive: true })
const at = (path: string) => join(root, path)
const kind = (name: string) => expect.objectContaining({ kind: name })

describe('settings', () => {
  test('are kept and readable by their owner only', () => {
    const folder = at('data')
    writeConfig(folder, { connection: { workspace: 'https://x', token: 't', organizationName: null, connectedAt: 'now' }, folders: [], hidden: [], proxy: null })
    expect(readConfig(folder).connection?.token).toBe('t')
    if (process.platform === 'win32') return
    expect(statSync(configPath(folder)).mode & 0o777).toBe(0o600)
    expect(statSync(folder).mode & 0o777).toBe(0o700)
  })

  test('none yet is an empty start, broken ones are named', () => {
    expect(readConfig(at('nothing'))).toEqual({ connection: null, folders: [], hidden: [], proxy: null })
    mkdirSync(at('broken'))
    writeFileSync(configPath(at('broken')), '{')
    expect(() => readConfig(at('broken'))).toThrow(kind('config_broken'))
  })
})

describe('shared folders', () => {
  test('get their own names, a second one of the same name gets a number, and saving is off', () => {
    expect(withFolders([{ path: at('a/Projekte') }, { path: at('b/Projekte') }])).toEqual([
      { name: 'Projekte', path: at('a/Projekte'), saves: false },
      { name: 'Projekte (2)', path: at('b/Projekte'), saves: false },
    ])
  })

  test.each([
    ['one inside the other', 'a/Projekte/Pläne'],
    ['one around the other', 'a'],
    ['the same again', 'a/Projekte'],
  ])('%s is refused', (_, second) => {
    expect(() => withFolders([{ path: at('a/Projekte') }, { path: at(second) }])).toThrow(kind('folders_overlap'))
  })

  test('a link to a shared folder is that folder', () => {
    symlinkSync(at('a/Projekte'), at('link'))
    expect(() => withFolders([{ path: at('a/Projekte') }, { path: at('link') }])).toThrow(kind('folders_overlap'))
  })

  test('what is no folder, not there or closed is named', () => {
    writeFileSync(at('file.pdf'), '')
    expect(() => withFolder([], { path: at('file.pdf') })).toThrow(kind('not_a_folder'))
    expect(() => withFolder([], { path: at('missing') })).toThrow(kind('folder_missing'))
    mkdirSync(at('closed/inner'), { recursive: true })
    chmodSync(at('closed'), 0)
    if (process.getuid?.()) expect(() => withFolder([], { path: at('closed/inner') })).toThrow(kind('folder_closed'))
    chmodSync(at('closed'), 0o700)
  })

  test('names with a slash, too long or taken are refused', () => {
    expect(() => withFolder([], { path: at('c'), name: 'a/b' })).toThrow(kind('folder_name'))
    expect(() => withFolder([], { path: at('c'), name: 'x'.repeat(201) })).toThrow(kind('folder_name'))
    expect(() => withFolder(withFolders([{ path: at('a/Projekte') }]), { path: at('c'), name: 'projekte' })).toThrow(kind('name_taken'))
  })

  test('a whole disk has a name too', () => {
    expect(nameOf('/')).toBe('Disk root')
  })
})

describe('folders that stay with the office', () => {
  test('one name covers its other spellings and is kept once', () => {
    const hidden = withHidden(['99_Büro', '99_BUERO', '99_Bu\u0308ro', '99_Intern'], [])
    expect(hidden).toEqual(['99_Büro', '99_Intern'])
    expect(isHidden(hidden, '99_intern')).toBe(true)
    expect(isHidden(hidden, '99_Intern alt')).toBe(false)
  })

  test.each(['', ' ', '..', '.', 'Projekte/99_Intern', '99_*', '\u200b'])('“%s” is no name and is refused, so that nobody relies on it', (name) => {
    expect(() => withHidden([name], [])).toThrow(kind('hidden_name'))
  })

  test('a folder is either shared or hidden, whichever comes first', () => {
    const shared = withFolder([], { path: at('a/Projekte'), name: 'Arbeit' })
    for (const name of ['arbeit', 'PROJEKTE']) {
      expect(() => withHidden([name], shared)).toThrow(kind('shared_and_hidden'))
      expect(() => withFolder([], { path: at('a/Projekte'), name: 'Arbeit' }, [name])).toThrow(kind('shared_and_hidden'))
    }
  })
})

describe('where the settings lie', () => {
  const machine = (more: Partial<Machine>): Machine => ({ platform: 'linux', env: {}, home: '/home/anna', administrator: false, exists: () => false, ...more })

  test.each([
    ['an administrator', machine({ administrator: true }), '/var/lib/file-server'],
    ['a person', machine({}), '/home/anna/.local/share/file-server'],
    ['a person where the service is installed', machine({ exists: () => true }), '/var/lib/file-server'],
    ['a container that names the place', machine({ administrator: true, env: { FILE_SERVER_DATA: '/data' } }), '/data'],
    ['Windows', machine({ platform: 'win32', administrator: true, env: { ProgramFiles: 'D:\\Programs', ProgramData: 'D:\\ProgramData' } }), `D:\\Programs\\${PRODUCT_NAME}\\File Server\\data`],
  ])('%s', (_, given, place) => {
    expect(dataFolder(given)).toBe(place)
  })
})

describe('language', () => {
  test.each([
    ['de-AT,de;q=0.9,en;q=0.8', 'de'],
    ['en-GB,en;q=0.9,de;q=0.8', 'en'],
    ['fr-FR,fr;q=0.9,de;q=0.5', 'de'],
    ['de;q=0.3,en;q=0.9', 'en'],
    ['fr', 'en'],
    [undefined, 'en'],
  ])('a browser that asks for %s', (accepted, language) => {
    expect(languageOfBrowser(accepted)).toBe(language)
  })

  test('a system in German, or with no word about it', () => {
    expect(languageOfSystem({ LANG: 'de_AT.UTF-8' })).toBe('de')
    expect(languageOfSystem({}, 'de-DE')).toBe('de')
    expect(languageOfSystem({ LANG: 'C' }, 'de-DE')).toBe('en')
  })
})
