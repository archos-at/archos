import fs, { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { DirectoryChanged, createInDirectory, identityOf, inDirectory, openProven, readDirectoryInPlace, statInPlace } from '../src/folders/anchored.ts'
import { liesInside } from '../src/folders/path-rules.ts'
import { walk } from '../src/folders/walk.ts'
import { failsWith, office, put, temporaryFolder } from './office.ts'

const SECRET = 'Gehaltsliste'

function neighbours() {
  const all = office()
  const { projects, outside } = all
  put(outside, { 'geheim.txt': SECRET })
  put(projects, { 'Lindengasse/offen.txt': 'offen', 'Lindengasse/Pläne/a.txt': 'plan', 'Marktplatz/geheim.txt': SECRET })
  return all
}

describe('a call reaches nothing but its folder', () => {
  it.each(['../Marktplatz/geheim.txt', 'Pläne/../../Marktplatz/geheim.txt', '..', '../..', '../../Personal/geheim.txt', '/etc/passwd', '..\\Marktplatz\\geheim.txt', 'Pläne/\0/../../Marktplatz/geheim.txt', '%2e%2e/Marktplatz/geheim.txt', '../Lindengasse2'])('%s', async (written) => {
    const { call } = neighbours()
    const [file] = (await call('read', { folder: 'Projekte/Lindengasse', paths: [written] })).files
    expect(file?.problem).toMatch(/^(?:refused|not_found)$/)
    expect(file?.text).toEqual([])
    for (const tool of ['list', 'glob', 'grep'] as const) await expect(call(tool, { folder: 'Projekte/Lindengasse', path: written, pattern: '*', ...(tool === 'list' ? { pattern: undefined } : {}) })).rejects.toMatchObject({ code: expect.stringMatching(/^(?:refused|not_found)$/) as string })
  })

  it.each(['Projekte/../Personal', 'Projekte/Lindengasse/../Marktplatz', '../Personal', 'Projekte/..', '..', '/', ''])('not with the folder %s either', async (folder) => {
    await expect(neighbours().call('list', { folder })).rejects.toMatchObject({ code: expect.stringMatching(/^(?:refused|not_found|invalid)$/) as string })
  })

  it('does not take a folder for one whose name begins the same', () => {
    const inside = (real: string, directory: string) => liesInside(path.normalize(real), path.normalize(directory))
    expect(inside('/a/Projekt', '/a/Projekt')).toBe(true)
    expect(inside('/a/Projekt/b', '/a/Projekt')).toBe(true)
    expect(inside('/a/Projekt 2/b', '/a/Projekt')).toBe(false)
    expect(inside('/b', '/')).toBe(true)
  })
})

describe('links', () => {
  it('lead nowhere outside, also not into the project beside it', async () => {
    const { projects, outside, call } = neighbours()
    const here = path.join(projects, 'Lindengasse')
    symlinkSync(path.join(projects, 'Marktplatz'), path.join(here, 'Nachbar'))
    symlinkSync('../Marktplatz/geheim.txt', path.join(here, 'nachbar.txt'))
    symlinkSync(outside, path.join(here, 'Personal'))
    symlinkSync(process.execPath, path.join(here, 'programm.txt'))
    symlinkSync('fehlt.txt', path.join(here, 'kaputt.txt'))
    const { files } = await call('read', { folder: 'Projekte/Lindengasse', paths: ['Nachbar/geheim.txt', 'nachbar.txt', 'Personal/geheim.txt', 'programm.txt', 'kaputt.txt'] })
    expect(files.map(({ problem }) => problem)).toEqual(['refused', 'refused', 'refused', 'refused', 'not_found'])
    const found = await call('glob', { folder: 'Projekte/Lindengasse', pattern: '*' })
    expect(found.files.map(({ path: at }) => at)).toEqual(['Pläne/a.txt', 'offen.txt'])
    expect(found.complete).toBe(false)
    expect(found.unopened?.sort()).toEqual(['Nachbar', 'Personal', 'nachbar.txt', 'programm.txt'])
    expect((await call('grep', { folder: 'Projekte/Lindengasse', pattern: SECRET })).total).toBe(0)
    await expect(call('list', { folder: 'Projekte/Lindengasse', path: 'Nachbar' })).rejects.toMatchObject(failsWith('refused'))
    await expect(call('list', { folder: 'Projekte/Lindengasse/Nachbar' })).rejects.toMatchObject(failsWith('refused'))
    const sent = await call('send', { folder: 'Projekte/Lindengasse', path: 'nachbar.txt', max_bytes: 100 }, { transfer: { upload: () => Promise.reject(new Error('nothing may be sent')), download: () => Promise.reject(new Error('')) } })
    expect(sent).toEqual({ path: 'nachbar.txt', problem: 'refused' })
    await expect(call('save', { folder: 'Projekte/Lindengasse', path: 'Nachbar/neu.txt', size: 0, sha256: '0'.repeat(64) }, { transfer: { upload: async () => {}, download: () => Promise.reject(new Error('')) } })).rejects.toMatchObject(failsWith('refused'))
  })

  it('are followed inside the folder, without going round in circles', async () => {
    const { projects, call } = neighbours()
    const here = path.join(projects, 'Lindengasse')
    symlinkSync('Pläne', path.join(here, 'Aktuell'))
    symlinkSync('..', path.join(here, 'Pläne/zurück'))
    symlinkSync('../offen.txt', path.join(here, 'Pläne/verweis.txt'))
    expect((await call('read', { folder: 'Projekte/Lindengasse', paths: ['Aktuell/a.txt', 'Pläne/verweis.txt', 'Pläne/zurück/offen.txt'] })).files.map(({ path: at, text }) => [at, text[0]?.text])).toEqual([['Aktuell/a.txt', 'plan'], ['Pläne/verweis.txt', 'offen'], ['Pläne/zurück/offen.txt', 'offen']])
    const found = await call('glob', { folder: 'Projekte/Lindengasse', pattern: '*' })
    expect(found).toMatchObject({ complete: true, total: 3 })
    expect((await call('list', { folder: 'Projekte/Lindengasse' })).entries.map(({ path: at, kind }) => [at, kind])).toEqual([['Pläne', 'folder'], ['Aktuell', 'folder'], ['offen.txt', 'file']])
    expect((await call('list', { folder: 'Projekte/Lindengasse', path: 'Aktuell' })).entries.map(({ path: at }) => at)).toContain('Aktuell/a.txt')
  })

  it('do not take the shared folder itself elsewhere once a project is a link', async () => {
    const { projects, call } = neighbours()
    symlinkSync('Marktplatz', path.join(projects, 'Linkprojekt'))
    await expect(call('list', { folder: 'Projekte/Linkprojekt' })).rejects.toMatchObject(failsWith('refused', /link/))
  })
})

describe.skipIf(process.platform === 'win32')('a folder that is swapped for a link between the check and the use', () => {
  function swapped() {
    const root = temporaryFolder()
    put(root, { 'in/P/a.txt': 'offen', 'out/a.txt': SECRET })
    const real = path.join(root, 'in/P')
    const swap = (): void => {
      renameSync(real, `${real}-alt`)
      symlinkSync(path.join(root, 'out'), real)
    }
    return { root, real, swap }
  }

  it('is neither listed nor described nor written into', () => {
    const { root, real, swap } = swapped()
    expect(inDirectory(real, readDirectoryInPlace).map(({ name }) => name)).toEqual(['a.txt'])
    swap()
    expect(() => inDirectory(real, readDirectoryInPlace)).toThrow(DirectoryChanged)
    expect(() => statInPlace(path.join(real, 'a.txt'))).toThrow(DirectoryChanged)
    writeFileSync(path.join(root, 'neu'), 'neu')
    expect(() => createInDirectory(real, { name: 'neu.txt', draft: 'neu.tmp', from: path.join(root, 'neu') })).toThrow(DirectoryChanged)
    expect(lstatSync(path.join(root, 'out/neu.txt'), { throwIfNoEntry: false })).toBeUndefined()
  })

  it('gives nothing to read: a file is opened by what it is, not by where it is', async () => {
    const { real, swap } = swapped()
    const identity = identityOf(statInPlace(path.join(real, 'a.txt')))
    await (await openProven(path.join(real, 'a.txt'), identity)).close()
    swap()
    await expect(openProven(path.join(real, 'a.txt'), identity)).rejects.toThrow(DirectoryChanged)
  })

  it('is named when it happens in the middle of a walk', async () => {
    const root = temporaryFolder()
    put(root, { 'in/a/1.txt': '1', 'in/b/2.txt': '2', 'out/geheim.txt': SECRET })
    const [folder, second] = [path.join(root, 'in'), path.join(root, 'in/b')]
    const seen: string[] = []
    const unopened: string[] = []
    await walk({
      folder: { real: folder, hides: () => false }, start: folder, shown: '', depth: 20, stats: true,
      onFile: ({ shown }) => {
        seen.push(shown)
        if (shown !== 'a/1.txt') return
        rmSync(second, { recursive: true })
        symlinkSync(path.join(root, 'out'), second)
      },
      onUnopened: (shown) => unopened.push(shown),
      beat: () => {},
    })
    expect(seen).toEqual(['a/1.txt'])
    expect(unopened).toEqual(['b'])
  })

  it('never shows what lies outside while somebody swaps all the time', async () => {
    const { projects, call } = neighbours()
    const [plans, kept] = [path.join(projects, 'Lindengasse/Pläne'), path.join(projects, 'Lindengasse/.kept')]
    const texts = new Set<string>()
    let going = true
    const swapping = (async () => {
      while (going) {
        renameSync(plans, kept)
        symlinkSync('../Marktplatz', plans)
        await new Promise(setImmediate)
        rmSync(plans)
        renameSync(kept, plans)
        await new Promise(setImmediate)
      }
    })()
    for (let turn = 0; turn < 60; turn += 1) {
      const answers = await Promise.allSettled([
        call('read', { folder: 'Projekte/Lindengasse', paths: ['Pläne/geheim.txt', 'Pläne/a.txt'] }),
        call('list', { folder: 'Projekte/Lindengasse', path: 'Pläne' }),
        call('grep', { folder: 'Projekte/Lindengasse', pattern: SECRET, output_mode: 'content' }),
      ])
      texts.add(JSON.stringify(answers.map((answer) => (answer.status === 'fulfilled' ? answer.value : null))))
    }
    going = false
    await swapping
    expect(texts.size).toBeGreaterThan(1)
    for (const text of texts) {
      expect(text).not.toContain(SECRET)
      expect(text).not.toMatch(/geheim\.txt","(?:size|kind)/)
    }
  }, 60_000)
})

it('keeps the recycle bin to itself', async () => {
  const { projects, call } = neighbours()
  mkdirSync(path.join(projects, 'Lindengasse/#recycle'))
  writeFileSync(path.join(projects, 'Lindengasse/#recycle/weg.txt'), SECRET)
  expect((await call('glob', { folder: 'Projekte/Lindengasse', pattern: '**' })).total).toBe(2)
  await expect(call('list', { folder: 'Projekte/Lindengasse', path: '#recycle' })).rejects.toMatchObject(failsWith('not_found'))
})

it('replaces nothing and leaves nothing half done on a disk that gives a file no second name', () => {
  const linking = vi.spyOn(fs, 'linkSync').mockImplementation(() => {
    throw Object.assign(new Error('not here'), { code: 'EPERM' })
  })
  onTestFinished(() => linking.mockRestore())
  const root = temporaryFolder()
  put(root, { 'in/da.txt': 'alt', neu: 'neu' })
  const create = (name: string) => createInDirectory(path.join(root, 'in'), { name, draft: 'x.tmp', from: path.join(root, 'neu') })
  expect(create('b.txt').size).toBe(3)
  expect(() => create('da.txt')).toThrow(expect.objectContaining({ code: 'EEXIST' }))
  expect(readdirSync(path.join(root, 'in')).map((name) => [name, readFileSync(path.join(root, 'in', name), 'utf8')])).toEqual([['b.txt', 'neu'], ['da.txt', 'alt']])
  expect(linking).toHaveBeenCalledTimes(2)
})
