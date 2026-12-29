import { createHash } from 'node:crypto'
import { chmodSync, readdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { hides } from '../src/folders/names.ts'
import type { Transfer } from '../src/server.ts'
import { textsPath } from '../src/text/store.ts'
import { office, put } from './office.ts'

const HIDDEN = ['99_Intern', 'Büro-Notizen']
const FEE = 'Honorar 4711'
const transfer: Transfer = { upload: () => Promise.reject(new Error('nothing may be sent')), download: async () => new Blob([FEE]).stream() }

function withFees() {
  const all = office({ hidden: HIDDEN })
  put(all.projects, {
    'P/Plan.txt': 'Schnitt',
    'P/Pläne/a.txt': 'Schnitt',
    'P/99_Intern/Honorar.txt': FEE,
    'P/99_Intern/tief/unten/Honorar.txt': FEE,
    'P/Pläne/alt/99_INTERN/Honorar.txt': FEE,
    'P/Pläne/BUERO-NOTIZEN/Honorar.txt': FEE,
    '99_Intern/Gehälter.txt': FEE,
    'Q/a.txt': 'Schnitt',
  })
  return all
}

/** What a tool says, whether it answers or refuses. */
const said = (answer: Promise<unknown>): Promise<unknown> => answer.catch(({ code, message }: { code: string; message: string }) => ({ code, message }))

describe('a folder the office keeps to itself', () => {
  it('is not listed, counted, found or searched, and nobody is told of it', async () => {
    const { projects, call } = withFees()
    chmodSync(path.join(projects, 'P/99_Intern'), 0)
    try {
      expect((await call('list', { folder: 'Projekte' })).entries).toMatchObject([{ path: 'P', files: 2 }, { path: 'Q', files: 1 }])
      const answers = [
        await call('list', { folder: 'Projekte/P', depth: 20 }),
        await call('list', { folder: 'Projekte/P', depth: 20, name_contains: 'honorar' }),
        await call('glob', { folder: 'Projekte/P', pattern: '**' }),
        await call('glob', { folder: 'Projekte', pattern: '**/99_Intern/**' }),
        await call('grep', { folder: 'Projekte', pattern: '4711', output_mode: 'content' }),
        await call('grep', { folder: 'Projekte', pattern: '\\d+', mode: 'regex' }),
      ]
      expect(JSON.stringify(answers)).not.toMatch(/honorar|intern|notizen|gehälter/i)
      expect(answers.map(({ total }) => total)).toEqual([4, 0, 2, 0, 0, 0])
      expect(answers.map(({ complete }) => complete)).toEqual(answers.map(() => true))
    } finally {
      chmodSync(path.join(projects, 'P/99_Intern'), 0o755)
    }
  })

  it.each([
    ['99_Intern', '98_Intern'],
    ['99_intern', '98_intern'],
    ['99_Intern/Honorar.txt', '98_Intern/Honorar.txt'],
    ['Pläne/alt/99_Intern/Honorar.txt', 'Pläne/alt/98_Intern/Honorar.txt'],
    ['Plaene/Bu\u0308ro-Notizen/Honorar.txt', 'Plaene/Bu\u0308ro-Listen/Honorar.txt'],
    ['Pläne/Buero–Notizen', 'Pläne/Buero–Listen'],
    ['./Pläne//alt/99_Intern', './Pläne//alt/98_Intern'],
  ])('%s is answered like %s, which is not there', async (hidden, absent) => {
    const { projects, call } = withFees()
    const ask = async (at: string): Promise<string> => {
      const asked = { folder: 'Projekte/P', path: at }
      const told = [
        await said(call('list', asked)), await said(call('glob', { ...asked, pattern: '*' })), await said(call('grep', { ...asked, pattern: '4711' })),
        await said(call('read', { folder: 'Projekte/P', paths: [at] })), await said(call('send', { ...asked, max_bytes: 100 }, { transfer })),
        await said(call('save', { ...asked, path: `${at}/neu.txt`, size: FEE.length, sha256: createHash('sha256').update(FEE).digest('hex') }, { transfer })),
        await said(call('list', { folder: `Projekte/P/${at}` })),
      ]
      return JSON.stringify(told).replaceAll(at, 'IT')
    }
    const answer = await ask(hidden)
    expect(answer.replaceAll('99_', '98_')).toBe(await ask(absent))
    expect(answer).not.toContain(FEE)
    expect(readdirSync(path.join(projects, 'P/99_Intern')).sort()).toEqual(['Honorar.txt', 'tief'])
  })

  it('is refused as the folder of a call too, and as a part of one', async () => {
    const { call } = withFees()
    for (const folder of ['Projekte/99_Intern', 'Projekte/P/99_Intern', 'Projekte/P/99_Intern/tief', 'Projekte/P/Pläne/alt/99_INTERN']) {
      await expect(call('list', { folder }), folder).rejects.toMatchObject({ code: 'not_found', message: `There is no folder “${folder}” on this server.` })
    }
  })

  it('is not reached through a link', async () => {
    const { projects, call } = withFees()
    symlinkSync('99_Intern', path.join(projects, 'P/Ablage'))
    symlinkSync('99_Intern/Honorar.txt', path.join(projects, 'P/Verweis.txt'))
    const folder = 'Projekte/P'
    expect((await call('read', { folder, paths: ['Ablage/Honorar.txt', 'Verweis.txt'] })).files.map(({ problem }) => problem)).toEqual(['not_found', 'not_found'])
    expect(await call('glob', { folder, pattern: '*' })).toMatchObject({ total: 2, complete: true })
    expect((await call('list', { folder })).entries.map(({ path: at }) => at)).toEqual(['Pläne', 'Plan.txt'])
  })

  it('takes no new file that would bear its name', async () => {
    const { call } = withFees()
    const save = (folder: string) => call('save', { folder, path: '99_intern', size: FEE.length, sha256: createHash('sha256').update(FEE).digest('hex') }, { transfer })
    expect(await said(save('Projekte/P'))).toEqual(await said(save('Projekte/Q')))
    await expect(save('Projekte/Q')).rejects.toMatchObject({ code: 'invalid' })
  })

  it('leaves the list of texts when it is hidden later, and is not read ahead', async () => {
    const { projects, data, server, call } = office()
    put(projects, { 'P/Plan.txt': 'Schnitt', 'P/99_Intern/Honorar.txt': FEE })
    expect((await call('grep', { folder: 'Projekte', pattern: '4711' })).total).toBe(1)
    await server.stop()
    const again = office({ folders: [{ name: 'Projekte', path: projects, saves: false }], dataFolder: data, hidden: HIDDEN, readAhead: true })
    await expect.poll(() => again.server.reading(), { timeout: 20_000 }).toEqual({ files: 1, read: 1, withoutText: 0, waiting: 0 })
    const texts = new DatabaseSync(textsPath(data), { readOnly: true })
    expect(texts.prepare('SELECT path FROM files').all()).toEqual([{ path: path.join(projects, 'P/Plan.txt') }])
    expect(texts.prepare('SELECT count(*) AS count FROM texts').get()).toEqual({ count: 1 })
    texts.close()
  })
})

it('compares whole names', () => {
  expect(hides(HIDDEN, 'P/99_intern/x')).toBe(true)
  expect(hides(HIDDEN, '/srv/BÜRO-NOTIZEN')).toBe(true)
  expect(hides(HIDDEN, 'P/99_Internes/99_Intern.txt')).toBe(false)
  expect(hides([], 'P/99_Intern')).toBe(false)
})
