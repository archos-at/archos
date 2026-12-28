import { createHash } from 'node:crypto'
import { appendFileSync, chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Transfer } from '../src/server.ts'
import contract from '../../../contracts/file-server.json' with { type: 'json' }
import { inputSchemas, outputSchemas, type ToolName } from '../src/tools/schemas.ts'
import { madePdf, madeWord, wordParagraph } from './made-files.ts'
import { failsWith, office, put } from './office.ts'

const sha256 = (content: string | Buffer): string => createHash('sha256').update(content).digest('hex')

function transferOf(incoming: Record<number, Buffer> = {}): Transfer & { sent: Map<number, Buffer> } {
  const sent = new Map<number, Buffer>()
  return {
    sent,
    async upload(index, stream, size) {
      const pieces: Uint8Array[] = []
      for await (const piece of stream) pieces.push(piece)
      const whole = Buffer.concat(pieces)
      expect(whole.length).toBe(size)
      sent.set(index, whole)
    },
    download: async (index) => new Blob([new Uint8Array(incoming[index] as Buffer)]).stream(),
  }
}

describe('the contract', () => {
  it.each(Object.keys(contract.tools) as ToolName[])('%s: its example is an answer of this program, and its arguments are taken', (name) => {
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

  it('narrows to files, newest first, page by page', async () => {
    const { projects, call } = office()
    put(projects, { 'P/Protokoll 1.pdf': '1', 'P/x/Protokoll 2.pdf': '2' }, '2026-03-01T12:00:00Z')
    put(projects, { 'P/x/PROTOKOLL 3.pdf': '3', 'P/Plan.pdf': '4' }, '2026-06-01T12:00:00Z')
    const first = await call('list', { folder: 'Projekte/P', depth: 20, name_contains: 'protokoll', sort: 'newest', limit: 1 })
    expect(first).toMatchObject({ total: 3, complete: false, next_offset: 1, entries: [{ path: 'x/PROTOKOLL 3.pdf', kind: 'file' }] })
    expect(await call('list', { folder: 'Projekte/P', depth: 20, changed_since: '2026-05-01' })).toMatchObject({ total: 2, complete: true })
    expect((await call('list', { folder: 'Projekte/P', name_contains: 'protokoll' })).total).toBe(1)
  })

  it('names a folder it may not open, and goes on', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a/1.txt': '1', 'P/zu/2.txt': '2', 'P/z/3.txt': '3' })
    const closed = path.join(projects, 'P/zu')
    chmodSync(closed, 0)
    try {
      expect(await call('glob', { folder: 'Projekte/P', pattern: '*' })).toMatchObject({ total: 2, complete: false, unopened: ['zu'] })
      const { entries, complete, unopened } = await call('list', { folder: 'Projekte/P' })
      expect({ complete, unopened }).toEqual({ complete: false, unopened: ['zu'] })
      expect(entries.map(({ files }) => files)).toEqual([1, 1, undefined])
      expect(await call('grep', { folder: 'Projekte/P', pattern: '3' })).toMatchObject({ total: 1, complete: false, unopened: ['zu'] })
    } finally {
      chmodSync(closed, 0o755)
    }
  })
})

describe('names', () => {
  it('finds a folder under any spelling and answers as the disk spells it', async () => {
    const { projects, call } = office()
    put(projects, { ['Übergabe Pla\u0308ne/Tür 1.txt']: 'x' })
    for (const folder of ['Projekte/Übergabe Pläne', 'projekte/uebergabe plaene', 'Projekte/U\u0308bergabe Pla\u0308ne/', 'Projekte/ÜBERGABE PLÄNE']) {
      expect((await call('read', { folder, paths: ['tuer 1.TXT'] })).files, folder).toMatchObject([{ path: 'Tür 1.txt', text: [{ page: 1, text: 'x' }] }])
    }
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
    for (let turn = 0; turn < 8 && last.not_read_yet.count > 0; turn += 1) {
      const next = await call('grep', { folder: 'Projekte/P', pattern: 'Fund' }, { deadline: new Date(Date.now() + 8000) })
      expect(next.not_read_yet.count).toBeLessThan(last.not_read_yet.count)
      last = next
    }
    expect(last).toMatchObject({ total: 24, complete: true })
  }, 90_000)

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

describe('shared folders', () => {
  it('says which is out of reach', async () => {
    const { projects, archive, server, call } = office()
    put(projects, { 'a.txt': 'a' })
    expect(await server.folders()).toEqual([{ name: 'Projekte', saves: true, problem: null }, { name: 'Archiv', saves: false, problem: null }])
    rmSync(archive, { recursive: true })
    expect((await server.folders()).map(({ problem }) => problem)).toEqual([null, 'unreachable'])
    await expect(call('list', { folder: 'Archiv' })).rejects.toMatchObject(failsWith('unreachable', /Archiv/))
  })

  it('takes a drive that is away for that, not for an empty folder', async () => {
    const { projects, server, call } = office()
    put(projects, { 'a.txt': 'a' })
    await call('grep', { folder: 'Projekte', pattern: 'a' })
    rmSync(path.join(projects, 'a.txt'))
    expect((await server.folders())[0]?.problem).toBe('unreachable')
  })
})

describe('send', () => {
  it('sends the bytes and says what it could not send', async () => {
    const { projects, call } = office()
    const plan = Buffer.alloc(3_000_000, 'plan')
    put(projects, { 'P/a.dwg': plan, 'P/b.txt': 'b', 'P/groß.pdf': Buffer.alloc(9_000_000), 'P/leer.txt': '' })
    const transfer = transferOf()
    const { files } = await call('send', { folder: 'Projekte/P', files: ['a.dwg', 'gross.pdf', 'fehlt', '../../x', 'b.txt', 'leer.txt'].map((at, index) => ({ path: at, index })), max_bytes: 5_000_000 }, { transfer })
    expect(files.map(({ path: at, problem }) => [at, problem])).toEqual([['a.dwg', undefined], ['groß.pdf', 'too_large'], ['fehlt', 'not_found'], ['../../x', 'refused'], ['b.txt', undefined], ['leer.txt', undefined]])
    expect(files[0]).toMatchObject({ size: 3_000_000, sha256: sha256(plan) })
    expect(files[5]).toMatchObject({ size: 0, sha256: sha256('') })
    expect(transfer.sent.get(0)?.equals(plan)).toBe(true)
    expect([...transfer.sent.keys()]).toEqual([0, 4, 5])
  })

  it('notices a file that changes under way, and sends the next one', async () => {
    const { projects, call } = office()
    put(projects, { 'P/a.bin': Buffer.alloc(8_000_000), 'P/b.txt': 'b' })
    const transfer = transferOf()
    const upload: Transfer['upload'] = async (index, stream, size) => {
      if (index === 0) appendFileSync(path.join(projects, 'P/a.bin'), 'mehr')
      await transfer.upload(index, stream, size)
    }
    const { files } = await call('send', { folder: 'Projekte/P', files: [{ path: 'a.bin', index: 0 }, { path: 'b.txt', index: 1 }], max_bytes: 1e9 }, { transfer: { ...transfer, upload } })
    expect(files).toMatchObject([{ problem: 'changed' }, { sha256: sha256('b') }])
    expect(transfer.sent.has(0)).toBe(false)
  })

  it('is not for a client without the link', async () => {
    await expect(office().call('send', { folder: 'Projekte', files: [{ path: 'a', index: 0 }], max_bytes: 1 })).rejects.toMatchObject(failsWith('invalid'))
  })
})

describe('save', () => {
  const content = Buffer.from('Protokoll 15')
  const save = (at: string, more = {}) => ({ folder: 'Projekte/P', path: at, index: 0, size: content.length, sha256: sha256(content), ...more })

  it('puts a new file into a folder and never touches one that is there', async () => {
    const { projects, data, call } = office()
    put(projects, { 'P/Protokolle/Übersicht.txt': 'alt' })
    const transfer = transferOf({ 0: content })
    expect(await call('save', save('protokolle/Protokoll 15.txt'), { transfer })).toMatchObject({ path: 'Protokolle/Protokoll 15.txt', size: content.length })
    expect(readFileSync(path.join(projects, 'P/Protokolle/Protokoll 15.txt'))).toEqual(content)
    for (const at of ['Protokolle/Protokoll 15.txt', 'Protokolle/PROTOKOLL 15.txt', 'Protokolle/Uebersicht.txt']) await expect(call('save', save(at), { transfer }), at).rejects.toMatchObject(failsWith('exists'))
    expect(readFileSync(path.join(projects, 'P/Protokolle/Übersicht.txt'), 'utf8')).toBe('alt')
    expect(readdirSync(path.join(data, 'incoming'))).toEqual([])
  })

  it('refuses what the office did not allow, a folder that is not there, and names no computer takes', async () => {
    const { projects, archive, call } = office()
    mkdirSync(path.join(projects, 'P'))
    mkdirSync(path.join(archive, 'P'))
    const transfer = transferOf({ 0: content })
    await expect(call('save', save('a.txt', { folder: 'Archiv/P' }), { transfer })).rejects.toMatchObject(failsWith('refused'))
    await expect(call('save', save('neu/a.txt'), { transfer })).rejects.toMatchObject(failsWith('not_found'))
    await expect(call('save', save('../a.txt'), { transfer })).rejects.toMatchObject(failsWith('refused'))
    for (const name of ['a:b.txt', 'NUL.txt', 'a.txt.', '~$a.docx', 'a?.txt', '\\a.txt']) await expect(call('save', save(name), { transfer }), name).rejects.toMatchObject(failsWith('invalid'))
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
