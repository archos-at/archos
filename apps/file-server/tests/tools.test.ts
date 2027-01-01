import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { HelperPool } from '../src/helpers/pool.ts'
import type { FileServer, Transfer } from '../src/server.ts'
import contract from '../../../contracts/file-server.json' with { type: 'json' }
import { identityOf } from '../src/folders/anchored.ts'
import { TextReader } from '../src/text/reader.ts'
import { Texts, TextsToRead, textsPath } from '../src/text/store.ts'
import type { Located } from '../src/tools/look.ts'
import { inputSchemas, outputSchemas, type ToolName } from '../src/tools/schemas.ts'
import { madePdf, madeWord, wordParagraph } from './made-files.ts'
import { failsWith, office, put, temporaryFolder } from './office.ts'

const onWindows = process.platform === 'win32'
const icacls = (...args: string[]): Buffer => execFileSync('icacls.exe', args)
const sha256 = (content: string | Buffer): string => createHash('sha256').update(content).digest('hex')

function transferOf(incoming = Buffer.alloc(0)): Transfer & { sent: Buffer[] } {
  const sent: Buffer[] = []
  return {
    sent,
    async upload(stream, size) {
      const pieces: Uint8Array[] = []
      for await (const piece of stream) pieces.push(piece)
      const whole = Buffer.concat(pieces)
      expect(whole.length).toBe(size)
      sent.push(whole)
    },
    download: async () => new Blob([new Uint8Array(incoming)]).stream(),
  }
}

describe('the contract', () => {
  it.each(Object.keys(contract.tools) as (ToolName & keyof typeof contract.tools)[])('%s: its example is an answer of this program, and its arguments are taken', (name) => {
    const { example, input } = contract.tools[name]
    expect(outputSchemas[name].strict().parse(example)).toEqual(example)
    expect(Object.keys(inputSchemas[name].shape).sort()).toEqual(Object.keys(input).sort())
  })
})

describe('list', () => {
  it('shows folders first with how much lies in them, then files', async () => {
    const { projects, call } = office()
    put(projects, { 'Lindengasse/Pläne/a.pdf': 'a', 'Lindengasse/Pläne/Alt/b.pdf': 'b', 'Lindengasse/S-10.pdf': 'c', 'Lindengasse/S-9.pdf': 'dd', 'Lindengasse/Thumbs.db': 'x', 'Lindengasse/~$S-9.docx': 'x', 'Lindengasse/@eaDir/a.jpg': 'x' }, '2026-12-11T15:40:00Z')
    const answer = await call('list', { folder: 'Projekte/Lindengasse' })
    expect(answer).toMatchObject({
      total: 3,
      complete: true,
      entries: [
        { path: 'Pläne', kind: 'folder', files: 2 },
        { path: 'S-9.pdf', kind: 'file', size: 2, modified: '2026-12-11T15:40:00.000Z' },
        { path: 'S-10.pdf', kind: 'file', size: 1 },
      ],
    })
    expect((await call('list', { folder: 'Projekte/Lindengasse', depth: 3 })).entries.map(({ path: at }) => at)).toEqual(['Pläne', 'Pläne/Alt', 'Pläne/Alt/b.pdf', 'Pläne/a.pdf', 'S-9.pdf', 'S-10.pdf'])
    expect((await call('list', { folder: 'Projekte/Lindengasse', path: 'Pläne' })).entries).toMatchObject([{ path: 'Pläne/Alt', files: 1 }, { path: 'Pläne/a.pdf' }])
  })

  it('gives a folder the date of the newest file below it, not of the last change to its own names', async () => {
    const { projects, call } = office()
    put(projects, { 'Lindengasse/Pläne/Schnitte/S-1.dwg': 'a' }, '2026-12-11T15:40:00Z')
    put(projects, { 'Lindengasse/Pläne/alt.pdf': 'b', 'Mühlgasse/b.pdf': 'b', 'Mühlgasse/Kamera.jpg': 'c' }, '2019-03-01T12:00:00Z')
    put(projects, { 'Mühlgasse/falsch.pdf': 'd' }, '2098-01-01T00:00:00Z')
    mkdirSync(path.join(projects, 'Leer'))
    utimesSync(path.join(projects, 'Leer'), new Date('2021-05-05T00:00:00Z'), new Date('2021-05-05T00:00:00Z'))
    const dates = async (args: object) => Object.fromEntries((await call('list', { folder: 'Projekte', ...args })).entries.filter(({ kind }) => kind === 'folder').map(({ path: at, modified }) => [at, modified.slice(0, 10)]))
    expect(await dates({})).toEqual({ Leer: '2021-05-05', Lindengasse: '2026-12-11', Mühlgasse: '2019-03-01' })
    expect(await dates({ depth: 3 })).toMatchObject({ Lindengasse: '2026-12-11', 'Lindengasse/Pläne': '2026-12-11', 'Lindengasse/Pläne/Schnitte': '2026-12-11' })
  })

  it('remembers the dates it met while reading ahead, for folders too large to look through at once', async () => {
    const { projects, data, server } = office({ readAhead: true })
    put(projects, { 'Lindengasse/Pläne/S-1.dwg': 'a' }, '2026-12-11T15:40:00Z')
    await server.stop()
    const again = office({ folders: [{ name: 'Projekte', path: projects, saves: false }], dataFolder: data, readAhead: true })
    await expect.poll(() => again.server.reading(), { timeout: 20_000 }).not.toBeNull()
    const texts = new TextsToRead(textsPath(data))
    const newest = Date.parse('2026-12-11T15:40:00Z')
    await expect.poll(() => [texts.newestBelow(path.join(projects, 'Lindengasse')), texts.newestBelow(path.join(projects, 'Lindengasse/Pläne'))]).toEqual([newest, newest])
    texts.close()
  })

  it('knows a folder by its id after it was renamed and moved, and never takes a new one for it', async () => {
    const { projects, call } = office()
    put(projects, { 'Lindengasse/a.pdf': 'a', 'Archiv/2024/Mühlgasse/b.pdf': 'b' })
    const { id, entries } = await call('list', { folder: 'Projekte', with_ids: true })
    const known = entries.find((entry) => entry.path === 'Lindengasse')?.id
    expect(known).toMatch(/^[0-9a-f]{32}$/)
    expect(new Set([id, ...entries.map((entry) => entry.id)]).size).toBe(3)
    expect((await call('list', { folder: 'Projekte/Lindengasse', with_ids: true })).id).toBe(known)
    expect(JSON.stringify(await call('list', { folder: 'Projekte' }))).not.toContain('"id"')

    renameSync(path.join(projects, 'Lindengasse'), path.join(projects, 'Archiv/2024/Lindengasse 12'))
    put(projects, { 'Lindengasse/c.pdf': 'c' })
    expect(await call('list', { folder: 'Projekte', id: known, depth: 5 })).toMatchObject({ entries: [{ path: 'Archiv/2024/Lindengasse 12', kind: 'folder', id: known }], total: 1, complete: true })
    expect((await call('list', { folder: 'Projekte', id: known, depth: 2 })).entries).toEqual([])
    rmSync(path.join(projects, 'Archiv/2024/Lindengasse 12'), { recursive: true })
    expect(await call('list', { folder: 'Projekte', id: known, depth: 5 })).toMatchObject({ entries: [], total: 0, complete: true })
  })

  it('does not find a hidden folder by its id', async () => {
    const { projects, call } = office()
    put(projects, { 'Lindengasse/a.pdf': 'a' })
    const known = (await call('list', { folder: 'Projekte/Lindengasse', with_ids: true })).id
    renameSync(path.join(projects, 'Lindengasse'), path.join(projects, '@eaDir'))
    expect((await call('list', { folder: 'Projekte', id: known, depth: 5 })).entries).toEqual([])
  })

  it('narrows to files, newest first, page by page', async () => {
    const { projects, call } = office()
    put(projects, { 'P/Protokoll 1.pdf': '1', 'P/x/Protokoll 2.pdf': '2' }, '2026-03-01T12:00:00Z')
    put(projects, { 'P/x/PROTOKOLL 3.pdf': '3', 'P/Plan.pdf': '4' }, '2026-06-01T12:00:00Z')
    const first = await call('list', { folder: 'Projekte/P', depth: 20, name_contains: 'protokoll', sort: 'newest', limit: 1 })
    expect(first).toMatchObject({ total: 3, complete: false, next_offset: 1, entries: [{ path: 'x/PROTOKOLL 3.pdf', kind: 'file' }] })
    expect(await call('list', { folder: 'Projekte/P', depth: 20, changed_since: '2026-05-01' })).toMatchObject({ total: 2, complete: true })
    expect((await call('list', { folder: 'Projekte/P', name_contains: 'protokoll' })).total).toBe(1)
  })

  it('takes the words of a name in any order, and wants all of them', async () => {
    const { projects, call } = office()
    put(projects, { 'P/MFG-P-102_E Grundriss EG.pdf': '1', 'P/MFG-P-103 Grundriss OG.pdf': '2', 'P/EG Ansicht.pdf': '3' })
    expect((await call('list', { folder: 'Projekte/P', name_contains: 'EG  grundriss' })).entries).toMatchObject([{ path: 'MFG-P-102_E Grundriss EG.pdf' }])
  })

  it('does not open the folders a pattern leaves aside', async () => {
    const { projects, call } = office()
    put(projects, { '017 Linde/Pläne/a.pdf': '1', '018 Bad/Pläne/b.pdf': '2' })
    chmodSync(path.join(projects, '018 Bad'), 0)
    try {
      expect(await call('glob', { folder: 'Projekte', pattern: '017*/**/*.pdf' })).toMatchObject({ total: 1, complete: true })
    } finally {
      chmodSync(path.join(projects, '018 Bad'), 0o755)
    }
  })

  it('names a folder it may not open, and goes on', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a/1.txt': '1', 'P/zu/2.txt': '2', 'P/z/3.txt': '3' })
    const closed = path.join(projects, 'P/zu')
    const [close, open] = onWindows
      ? [() => icacls(closed, '/deny', '*S-1-1-0:(RD)'), () => icacls(closed, '/remove:d', '*S-1-1-0')]
      : [() => chmodSync(closed, 0), () => chmodSync(closed, 0o755)]
    close()
    try {
      expect(() => readdirSync(closed), 'this machine keeps to the lock; Git Bash hands an administrator the right to ignore it').toThrow()
      expect(await call('glob', { folder: 'Projekte/P', pattern: '*' })).toMatchObject({ total: 2, complete: false, unopened: ['zu'] })
      const { entries, complete, unopened } = await call('list', { folder: 'Projekte/P' })
      expect({ complete, unopened }).toEqual({ complete: false, unopened: ['zu'] })
      expect(entries.map(({ files }) => files)).toEqual([1, 1, undefined])
      expect(await call('grep', { folder: 'Projekte/P', pattern: '3' })).toMatchObject({ total: 1, complete: false, unopened: ['zu'] })
    } finally {
      open()
    }
  })
})

it('answers for a file whose date no calendar has', async () => {
  const { projects, call } = office()
  put(projects, { 'P/a.txt': 'Fund', 'P/b.txt': 'Fund' }, '2026-03-01T12:00:00Z')
  const farAhead = Date.parse('+012000-01-01T00:00:00Z') / 1000
  utimesSync(path.join(projects, 'P/a.txt'), farAhead, farAhead)
  const kept = Math.min(statSync(path.join(projects, 'P/a.txt')).mtimeMs, Date.parse('9999-12-31T23:59:59.999Z'))
  const [damaged, sound] = [{ path: 'a.txt', modified: new Date(kept).toISOString() }, { path: 'b.txt', modified: '2026-03-01T12:00:00.000Z' }]
  const folder = 'Projekte/P'
  expect((await call('list', { folder })).entries).toMatchObject([damaged, sound])
  expect((await call('glob', { folder, pattern: '*', sort: 'newest' })).files).toMatchObject([damaged, sound])
  for (let turn = 0; turn < 2; turn += 1) expect(await call('grep', { folder, pattern: 'Fund' })).toMatchObject({ files: [damaged, sound], complete: true })
  expect((await call('read', { folder, paths: ['a.txt'] })).files).toMatchObject([{ ...damaged, text: [{ text: 'Fund' }] }])
  expect(await call('send', { folder, path: 'a.txt', max_bytes: 10 }, { transfer: transferOf() })).toMatchObject({ ...damaged, sha256: sha256('Fund') })
}, 30_000)

describe('names', () => {
  it('finds a folder under any spelling and answers as the disk spells it', async () => {
    const { projects, call } = office()
    put(projects, { ['Übergabe Pla\u0308ne/Tür 1.txt']: 'x' })
    for (const written of ['Übergabe Pläne/tuer 1.TXT', 'uebergabe plaene/Tür 1.txt', 'U\u0308bergabe Pla\u0308ne/tür 1.txt', 'ÜBERGABE PLÄNE/TÜR 1.txt']) {
      expect((await call('read', { folder: 'Projekte', paths: [written] })).files, written).toMatchObject([{ path: 'Übergabe Pla\u0308ne/Tür 1.txt', text: [{ page: 1, text: 'x' }] }])
    }
  })

  it('opens the folder of a call by its own name only, never one that looks alike', async () => {
    const { projects, archive, call } = office()
    put(projects, { 'Haus Müller/a.txt': 'unseres', 'Haus Mueller/fee.txt': 'fremdes', ['Pla\u0308ne O\u0308st/b.txt']: 'x' })
    for (const folder of ['Projekte/Haus Müller', 'Projekte/Haus Mu\u0308ller', 'Projekte/Haus Müller/']) expect((await call('list', { folder })).entries, folder).toMatchObject([{ path: 'a.txt' }])
    for (const folder of ['Projekte/Pläne Öst', 'Projekte/Pla\u0308ne O\u0308st']) expect((await call('list', { folder })).total, folder).toBe(1)
    renameSync(path.join(projects, 'Haus Müller'), path.join(archive, 'Haus Müller'))
    for (const tool of ['list', 'glob', 'grep'] as const) await expect(call(tool, { folder: 'Projekte/Haus Müller', ...(tool === 'list' ? {} : { pattern: '*' }) }), tool).rejects.toMatchObject(failsWith('not_found', /no folder “Projekte\/Haus Müller”/))
    await expect(call('read', { folder: 'Projekte/Haus Müller', paths: ['fee.txt'] })).rejects.toMatchObject(failsWith('not_found'))
    const inSmallLetters = call('list', { folder: 'Projekte/haus mueller' })
    if (existsSync(path.join(projects, 'haus mueller'))) expect((await inSmallLetters).entries).toMatchObject([{ path: 'fee.txt' }])
    else await expect(inSmallLetters).rejects.toMatchObject(failsWith('not_found'))
  })

  it('asks when a spelling could be two', async () => {
    const { projects, call } = office()
    put(projects, { 'P/Türen.txt': 'a', 'P/Tueren.txt': 'b' })
    expect((await call('read', { folder: 'Projekte/P', paths: ['Türen.txt', 'Tueren.txt'] })).files.map(({ text }) => text[0]?.text)).toEqual(['a', 'b'])
    await expect(call('list', { folder: 'Projekte', path: 'P/türen.TXT' })).rejects.toMatchObject(failsWith('not_found'))
  })

  it('says what is not there', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a.txt': 'a' })
    await expect(call('list', { folder: 'Projekte/Q' })).rejects.toMatchObject(failsWith('not_found', /Projekte\/Q/))
    await expect(call('list', { folder: 'Buchhaltung' })).rejects.toMatchObject(failsWith('not_found', /Buchhaltung/))
    await expect(call('list', { folder: 'Projekte/P', path: 'Statik' })).rejects.toMatchObject(failsWith('not_found', /Statik.*Projekte\/P/))
    await expect(call('list', { folder: 'Projekte/P', limit: 0 })).rejects.toMatchObject(failsWith('invalid', /limit/))
    await expect(call('glob', { folder: 'Projekte/P', pattern: ' ' })).rejects.toMatchObject(failsWith('invalid'))
    await expect(office().server.callTool('delete', {})).rejects.toMatchObject(failsWith('invalid', /delete/))
  })
})

describe('grep and read', () => {
  it('searches the kinds an office has, and says what it could not search', async () => {
    const { projects, call, server } = office()
    put(projects, {
      'P/Konzept.pdf': madePdf([{ text: ['Seite eins'] }, { text: ['Die Tür T04 wird als EI2 30-C', 'ausgeführt.'] }]),
      'P/Protokoll.docx': madeWord(wordParagraph('T04 und noch einmal T 04')),
      'P/Notiz.txt': 'nichts davon',
      'P/Leer.txt': '',
      'P/Scan 1972.pdf': madePdf(['scan']),
      'P/Beilage.pdf': madePdf([{ text: ['T04'] }, 'scan']),
      'P/Zu.pdf': readFileSync(new URL('files/locked.pdf', import.meta.url)),
      'P/Foto.jpg': 'T04',
    })
    const answer = await call('grep', { folder: 'Projekte/P', pattern: 't04' })
    expect(answer).toMatchObject({
      total: 3, complete: true, searched: 5,
      files: [{ path: 'Beilage.pdf', count: 1, pages: [1] }, { path: 'Konzept.pdf', count: 1, pages: [2] }, { path: 'Protokoll.docx', count: 2, pages: [1] }],
      without_text: { count: 2, paths: ['Scan 1972.pdf', 'Zu.pdf'] },
      partly_read: { count: 1, paths: ['Beilage.pdf'] },
      not_read_yet: { count: 0, paths: [] },
    })
    const content = await call('grep', { folder: 'Projekte/P', path: 'Konzept.pdf', pattern: 'EI2 30-C ausgefuehrt', output_mode: 'content' })
    expect(content.files[0]?.lines).toEqual([{ page: 2, text: 'Die Tür T04 wird als EI2 30-C\nausgeführt.' }])
    expect((await call('grep', { folder: 'Projekte/P', pattern: 'T\\d{2}', mode: 'regex', glob: '*.docx' })).files).toMatchObject([{ path: 'Protokoll.docx', count: 1 }])

    const { files } = await call('read', { folder: 'Projekte/P', paths: ['Konzept.pdf', 'Scan 1972.pdf', 'Zu.pdf', 'Foto.jpg', 'Fehlt.pdf', '../x', 'Leer.txt', 'Beilage.pdf'] })
    expect(files.map(({ path: at, problem, pages }) => [at, problem, pages])).toEqual([
      ['Konzept.pdf', undefined, 2], ['Scan 1972.pdf', 'no_text', 1], ['Zu.pdf', 'locked', undefined], ['Foto.jpg', 'kind', undefined],
      ['Fehlt.pdf', 'not_found', undefined], ['../x', 'refused', undefined], ['Leer.txt', undefined, undefined], ['Beilage.pdf', undefined, 2],
    ])
    expect(files.at(-1)).toMatchObject({ without_text: [2], cut: false })
    expect((await call('read', { folder: 'Projekte/P', paths: ['Konzept.pdf'], pages: '2-3' })).files[0]?.text).toHaveLength(1)
    expect(server.reading()).toBeNull()
  })

  it('reads a changed file anew', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a.txt': 'alt' }, '2026-01-01T00:00:00Z')
    expect((await call('grep', { folder: 'Projekte/P', pattern: 'alt' })).total).toBe(1)
    put(projects, { 'P/a.txt': 'neu' }, '2026-01-02T00:00:00Z')
    expect(await call('grep', { folder: 'Projekte/P', pattern: 'alt' })).toMatchObject({ total: 0, complete: true })
    expect((await call('grep', { folder: 'Projekte/P', pattern: 'neu' })).total).toBe(1)
  })

  it('stops at the characters it was given, at a page where it can', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a.pdf': madePdf([{ text: ['12345'] }, { text: ['67890'] }]), 'P/b.txt': 'abcdef' })
    expect((await call('read', { folder: 'Projekte/P', paths: ['a.pdf', 'b.txt'], max_characters: 8 })).files).toMatchObject([
      { text: [{ page: 1, text: '12345' }], cut: true }, { text: [{ page: 1, text: 'abc' }], cut: true },
    ])
  })

  it.skipIf(process.platform !== 'linux')('counts what stands everywhere without holding it in memory', async () => {
    const { projects, call } = office()
    const text = Array.from({ length: 250_000 }, (_, line) => `Punkt ${line} auf der Höhe 412.33 m`).join('\n')
    put(projects, { 'P/Punkte.txt': text })
    expect((await call('grep', { folder: 'Projekte/P', pattern: '.', mode: 'regex', output_mode: 'content', max_count: 2 })).files).toMatchObject([{ count: text.replaceAll('\n', '').length, lines: [{ page: 1 }, { page: 1 }] }])
    const held = readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
      try {
        const status = readFileSync(`/proc/${pid}/status`, 'utf8')
        return status.includes(`\nPPid:\t${process.pid}\n`) ? [Number(/VmHWM:\s+(\d+)/.exec(status)?.[1]) / 1000] : []
      } catch {
        return []
      }
    })
    expect(Math.max(...held)).toBeLessThan(500)
  }, 60_000)

  it('ends an endless expression and goes on answering', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a.txt': `${'a'.repeat(60)}!` })
    await call('grep', { folder: 'Projekte/P', pattern: 'a' })
    const endless = call('grep', { folder: 'Projekte/P', pattern: '(a+)+$', mode: 'regex' })
    const meanwhile = performance.now()
    expect((await call('glob', { folder: 'Projekte/P', pattern: '*' })).total).toBe(1)
    expect(performance.now() - meanwhile).toBeLessThan(2000)
    await expect(endless).rejects.toMatchObject(failsWith('invalid', /too long/))
    expect((await call('grep', { folder: 'Projekte/P', pattern: 'a' })).total).toBe(1)
  })

  it('keeps to the deadline, says what is left, and goes on when asked again', async () => {
    const { projects, call } = office()
    const slow = madePdf(Array.from({ length: 60 }, () => ({ content: Buffer.from(`${'q 1 0 0 1 5 5 cm 10 10 m 20 20 l S Q '.repeat(12000)}BT /F1 9 Tf 50 50 Td (Fund) Tj ET`) })))
    for (let index = 0; index < 24; index += 1) put(projects, { [`P/${index}.pdf`]: Buffer.concat([slow, Buffer.from(`%${index}\n`)]) }, `2026-01-${String(index + 1).padStart(2, '0')}T00:00:00Z`)
    const began = Date.now()
    const first = await call('grep', { folder: 'Projekte/P', pattern: 'Fund' }, { deadline: new Date(began + 4000) })
    expect(Date.now() - began).toBeLessThan(4000)
    expect(first.not_read_yet.count).toBeGreaterThan(0)
    expect(first.complete).toBe(false)
    expect(first.searched + first.not_read_yet.count).toBe(24)
    let last = first
    while (last.not_read_yet?.count > 0) {
      const next = await call('grep', { folder: 'Projekte/P', pattern: 'Fund' }, { deadline: new Date(Date.now() + 30_000) })
      expect(next.searched).toBeGreaterThanOrEqual(last.searched)
      last = next
    }
    expect(last).toMatchObject({ total: 24, complete: true })
  }, 180_000)

  it('is asked about too little time, or withdrawn', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a.txt': 'a' })
    await expect(call('list', { folder: 'Projekte/P' }, { deadline: new Date(Date.now() - 1) })).rejects.toMatchObject(failsWith('timeout'))
    await expect(call('list', { folder: 'Projekte/P' }, { signal: AbortSignal.abort() })).rejects.toMatchObject(failsWith('timeout'))
  })
})

describe('reading ahead', () => {
  it('reads everything by itself, and forgets what is gone', async () => {
    const { projects, archive, server, call } = office({ readAhead: true })
    put(projects, { 'P/a.txt': 'Fund', 'P/b.pdf': madePdf(['scan']), 'P/c.jpg': 'x' })
    put(archive, { 'd.txt': 'Fund' })
    await expect.poll(() => server.reading(), { timeout: 20_000 }).not.toBeNull()
    await server.stop()
    const again = office({ folders: [{ name: 'Projekte', path: projects, saves: false }, { name: 'Archiv', path: archive, saves: false }], readAhead: true })
    await expect.poll(() => again.server.reading(), { timeout: 20_000 }).toEqual({ files: 3, read: 2, withoutText: 1, waiting: 0 })
    expect(call).toBeTypeOf('function')
  })
})

it('holds nothing against files whose disk went away before they were read', async () => {
  const root = temporaryFolder()
  put(root, { 'Projekte/Protokoll.txt': 'Tür T04' })
  const real = path.join(root, 'Projekte', 'Protokoll.txt')
  const { size, mtimeMs } = lstatSync(real)
  const file: Located = { path: real, shown: 'Protokoll.txt', size, modified: Math.round(mtimeMs), identity: identityOf(lstatSync(real)), kind: 'plain' }
  const [texts, look] = [new Texts(path.join(root, 'data')), new HelperPool('look', { most: 1 })]
  const reader = new TextReader({ texts, folders: [], hidden: [], look, log: () => {} })
  const { signal } = new AbortController()
  try {
    renameSync(path.join(root, 'Projekte'), path.join(root, 'away'))
    await expect(reader.textOf(file, signal)).resolves.toBeNull()
    renameSync(path.join(root, 'away'), path.join(root, 'Projekte'))
    await expect(reader.textOf(file, signal)).resolves.toMatchObject({ state: 'text' })
  } finally {
    await Promise.all([reader.stop(), look.stop()])
    texts.close()
  }
})

it('looks through the folders once for all that is to be read', async () => {
  const run = vi.spyOn(HelperPool.prototype, 'run')
  onTestFinished(() => run.mockRestore())
  const { projects, archive, server } = office({ readAhead: true })
  await server.stop()
  put(projects, Object.fromEntries(Array.from({ length: 2100 }, (_, index) => [`P/${index}.txt`, ''])))
  put(archive, { 'a.txt': 'a' })
  run.mockClear()
  const again = office({ folders: [{ name: 'Projekte', path: projects, saves: false }, { name: 'Archiv', path: archive, saves: false }], readAhead: true })
  await expect.poll(() => again.server.reading(), { timeout: 50_000 }).toEqual({ files: 2101, read: 2101, withoutText: 0, waiting: 0 })
  expect(run.mock.calls.filter(([name]) => name === 'scan')).toHaveLength(2)
}, 60_000)

describe('shared folders', () => {
  it('that keep all who ask about them waiting leave room for the others', async () => {
    const { projects, archive, call } = office()
    put(projects, { 'a.txt': `${'a'.repeat(60)}!` })
    put(archive, { 'b.txt': 'b' })
    await call('grep', { folder: 'Projekte', pattern: 'a' })
    const stuck = Promise.allSettled(Array.from({ length: 6 }, () => call('grep', { folder: 'Projekte', pattern: '(a+)+$', mode: 'regex' }, { deadline: new Date(Date.now() + 8000) })))
    const began = Date.now()
    expect((await call('list', { folder: 'Archiv' })).total).toBe(1)
    expect(Date.now() - began).toBeLessThan(4000)
    expect((await stuck).every(({ status }) => status === 'rejected')).toBe(true)
  })

  it('are described as they were last, without waiting for a disk', async () => {
    const { server } = office()
    const answered = vi.fn()
    void server.folders().then(answered)
    await new Promise(setImmediate)
    expect(answered).toHaveBeenCalledOnce()
  })

  const problems = async (server: FileServer) => (await server.folders()).map(({ problem }) => problem)

  it('says which is out of reach, once it knows', async () => {
    const { projects, archive, server, call } = office()
    put(projects, { 'a.txt': 'a' })
    expect(await server.folders()).toEqual([{ name: 'Projekte', saves: true, problem: null }, { name: 'Archiv', saves: false, problem: null }])
    rmSync(archive, { recursive: true })
    await expect.poll(() => problems(server)).toEqual([null, 'unreachable'])
    await expect(call('list', { folder: 'Archiv' })).rejects.toMatchObject(failsWith('unreachable', /Archiv/))
  })

  it('takes a drive that is away for that, not for an empty folder', async () => {
    const { projects, server, call } = office()
    put(projects, { 'a.txt': 'a' })
    await call('grep', { folder: 'Projekte', pattern: 'a' })
    rmSync(path.join(projects, 'a.txt'))
    await expect.poll(() => problems(server)).toEqual(['unreachable', null])
  })

  it('takes it for that too when the office wrote down a link to it', async () => {
    const root = temporaryFolder()
    const [drive, link] = [path.join(root, 'drive'), path.join(root, 'link')]
    put(drive, { 'a.txt': 'a' })
    symlinkSync(drive, link, 'junction')
    const { server, call } = office({ folders: [{ name: 'Projekte', path: link, saves: false }] })
    await call('grep', { folder: 'Projekte', pattern: 'a' })
    rmSync(path.join(drive, 'a.txt'))
    await expect.poll(() => problems(server)).toEqual(['unreachable'])
  })
})

describe('send', () => {
  it('sends the bytes and says what it could not send', async () => {
    const { projects, call } = office()
    const plan = Buffer.alloc(3_000_000, 'plan')
    put(projects, { 'P/a.dwg': plan, 'P/groß.pdf': Buffer.alloc(9_000_000), 'P/leer.txt': '', 'P/x/b.txt': 'b' })
    const transfer = transferOf()
    const send = (at: string) => call('send', { folder: 'Projekte/P', path: at, max_bytes: 5_000_000 }, { transfer })
    expect(await send('a.dwg')).toMatchObject({ path: 'a.dwg', size: 3_000_000, sha256: sha256(plan) })
    expect(await send('leer.txt')).toMatchObject({ size: 0, sha256: sha256('') })
    expect(transfer.sent).toEqual([plan, Buffer.alloc(0)])
    expect(await send('gross.pdf')).toMatchObject({ path: 'groß.pdf', size: 9_000_000, problem: 'too_large' })
    expect(await Promise.all(['fehlt', 'x', '../../x'].map(send))).toEqual([{ path: 'fehlt', problem: 'not_found' }, { path: 'x', problem: 'not_found' }, { path: '../../x', problem: 'refused' }])
    expect(transfer.sent).toHaveLength(2)
  })

  it('tells the fingerprint of a file of any size, and sends nothing', async () => {
    const { projects, call } = office()
    const plan = Buffer.alloc(3_000_000, 'plan')
    put(projects, { 'P/a.dwg': plan })
    const transfer = transferOf()
    const asked = (at: string) => call('send', { folder: 'Projekte/P', path: at, max_bytes: 1, fingerprint: true }, { transfer })
    expect(await asked('a.dwg')).toMatchObject({ path: 'a.dwg', size: 3_000_000, sha256: sha256(plan) })
    expect(await asked('fehlt')).toEqual({ path: 'fehlt', problem: 'not_found' })
    expect(transfer.sent).toEqual([])
  })

  it('notices a file that changes under way', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a.bin': Buffer.alloc(8_000_000) })
    const transfer = transferOf()
    const upload: Transfer['upload'] = async (stream, size) => {
      appendFileSync(path.join(projects, 'P/a.bin'), 'mehr')
      await transfer.upload(stream, size)
    }
    expect(await call('send', { folder: 'Projekte/P', path: 'a.bin', max_bytes: 1e9 }, { transfer: { ...transfer, upload } })).toMatchObject({ path: 'a.bin', problem: 'changed' })
    expect(transfer.sent).toEqual([])
  })

  it('is not for a client without the link', async () => {
    await expect(office().call('send', { folder: 'Projekte', path: 'a', max_bytes: 1 })).rejects.toMatchObject(failsWith('invalid'))
  })
})

describe('save', () => {
  const content = Buffer.from('Protokoll 15')
  const save = (at: string, more = {}) => ({ folder: 'Projekte/P', path: at, size: content.length, sha256: sha256(content), ...more })

  it('puts a new file into a folder and never touches one that is there', async () => {
    const { projects, data, call } = office()
    put(projects, { 'P/Protokolle/Übersicht.txt': 'alt' })
    const transfer = transferOf(content)
    expect(await call('save', save('protokolle/Protokoll 15.txt'), { transfer })).toMatchObject({ path: 'Protokolle/Protokoll 15.txt', size: content.length })
    expect(readFileSync(path.join(projects, 'P/Protokolle/Protokoll 15.txt'))).toEqual(content)
    for (const at of ['Protokolle/Protokoll 15.txt', 'Protokolle/PROTOKOLL 15.txt', 'Protokolle/Uebersicht.txt']) await expect(call('save', save(at), { transfer }), at).rejects.toMatchObject(failsWith('exists'))
    expect(readFileSync(path.join(projects, 'P/Protokolle/Übersicht.txt'), 'utf8')).toBe('alt')
    expect(readdirSync(path.join(data, 'incoming'))).toEqual([])
  })

  it('shows a file only once it is whole, and clears away what an interruption left', async () => {
    const { projects, data, server, call } = office()
    const folder = path.join(projects, 'P')
    mkdirSync(folder)
    const [piece, pieces] = [Buffer.alloc(4_000_000, 'plan'), 100]
    const hash = createHash('sha256')
    for (let index = 0; index < pieces; index += 1) hash.update(piece)
    const wanted = save('plan.pdf', { size: piece.length * pieces, sha256: hash.digest('hex') })
    const download = async () => Readable.toWeb(Readable.from((function* () { for (let index = 0; index < pieces; index += 1) yield new Uint8Array(piece) })())) as ReadableStream<Uint8Array>
    const transfer = { ...transferOf(), download }
    const interrupted = call('save', wanted, { transfer }).catch(({ code }: { code: string }) => code)
    while (readdirSync(folder).length === 0) await sleep(1)
    await server.stop()
    expect(await interrupted).toBe('internal')
    expect(readdirSync(folder)).toEqual([expect.stringMatching(/^~being-saved-.*\.tmp$/)])

    const again = office({ folders: [{ name: 'Projekte', path: projects, saves: true }], dataFolder: data })
    await expect.poll(() => [readdirSync(folder), readdirSync(path.join(data, 'incoming'))]).toEqual([[], []])
    expect(await again.call('save', wanted, { transfer })).toMatchObject({ path: 'plan.pdf', size: piece.length * pieces })
    expect(readdirSync(folder)).toEqual(['plan.pdf'])
  }, 60_000)

  it('gives a name to one of those who want it at once', async () => {
    const { projects, call } = office()
    mkdirSync(path.join(projects, 'P'))
    const contents = Array.from({ length: 8 }, (_, index) => Buffer.alloc(2_000_000, `${index}`))
    const saved = await Promise.allSettled(contents.map((one) => call('save', save('a.bin', { size: one.length, sha256: sha256(one) }), { transfer: transferOf(one) })))
    const winners = saved.flatMap(({ status }, index) => (status === 'fulfilled' ? [index] : []))
    expect(winners).toHaveLength(1)
    for (const one of saved) if (one.status === 'rejected') expect(one.reason).toMatchObject(failsWith('exists'))
    expect(readFileSync(path.join(projects, 'P/a.bin')).equals(contents[winners[0] as number] as Buffer)).toBe(true)
    expect(readdirSync(path.join(projects, 'P'))).toEqual(['a.bin'])
  })

  it('refuses what the office did not allow, a folder that is not there, and names no computer takes', async () => {
    const { projects, archive, call } = office()
    mkdirSync(path.join(projects, 'P'))
    mkdirSync(path.join(archive, 'P'))
    const transfer = transferOf(content)
    await expect(call('save', save('a.txt', { folder: 'Archiv/P' }), { transfer })).rejects.toMatchObject(failsWith('refused'))
    await expect(call('save', save('neu/a.txt'), { transfer })).rejects.toMatchObject(failsWith('not_found'))
    await expect(call('save', save('../a.txt'), { transfer })).rejects.toMatchObject(failsWith('refused'))
    for (const name of ['a:b.txt', 'NUL.txt', 'a.txt.', '~$a.docx', 'a?.txt', ...(onWindows ? [] : ['\\a.txt'])]) await expect(call('save', save(name), { transfer }), name).rejects.toMatchObject(failsWith('invalid'))
    await expect(call('save', save('a.txt', { sha256: '0'.repeat(64) }), { transfer })).rejects.toMatchObject(failsWith('internal'))
    await expect(call('save', save('a.txt', { size: 3 }), { transfer })).rejects.toMatchObject(failsWith('internal'))
    expect(readdirSync(path.join(projects, 'P'))).toEqual([])
  })
})

it('leaves files and their dates as they are', async () => {
  const { projects, call } = office()
  put(projects, { 'P/a.txt': 'a' }, '2020-05-05T05:05:05Z')
  const at = path.join(projects, 'P/a.txt')
  utimesSync(at, new Date('2020-05-05T05:05:05Z'), new Date('2020-05-05T05:05:05Z'))
  await call('read', { folder: 'Projekte/P', paths: ['a.txt'] })
  expect(statSync(at).mtime.toISOString()).toBe('2020-05-05T05:05:05.000Z')
  expect(readdirSync(path.join(projects, 'P'))).toEqual(['a.txt'])
})
