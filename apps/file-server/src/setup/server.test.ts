import { PRODUCT_NAME } from '../config/product.ts'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { FakeWorkspace, GOOD_CODE } from '../../tests/fake-workspace.ts'
import { readConfig, writeConfig } from '../config/config.ts'
import { Problem } from '../config/problem.ts'
import { namesBelow } from './repeated-names.ts'
import { type Keeper, openSetup, type SetupOptions } from './server.ts'

vi.mock('./repeated-names.ts', async (original) => {
  const actual = await original<typeof import('./repeated-names.ts')>()
  return { ...actual, namesBelow: vi.fn(actual.namesBelow) }
})

const ends: (() => unknown)[] = []
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end()
})

interface Reply {
  status: number
  location: string | null
  page: string
  headers: http.IncomingHttpHeaders
}

async function opened({ enters = true, shares, ...more }: Omit<Partial<SetupOptions>, 'shares'> & { enters?: boolean; shares?: string[] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'file-server-setup-'))
  ends.push(() => rmSync(root, { recursive: true, force: true }))
  for (const folder of ['Projekte/2024_017 Lindengasse', 'Projekte/2025_003 Neubaugasse', 'Projekte/2025_004 Schule', 'Archiv', 'Buchhaltung/2023', 'Buchhaltung/2024', 'Buchhaltung/2025']) mkdirSync(join(root, folder), { recursive: true })
  writeFileSync(join(root, 'Projekte/2024_017 Lindengasse/S-101.pdf'), 'x')
  writeFileSync(join(root, 'Projekte/Thumbs.db'), 'x')
  const workspace = await new FakeWorkspace().start()
  ends.push(() => workspace.stop())
  const keeper = { install: vi.fn<Keeper['install']>(async () => ({ wholeMachine: true })), apply: vi.fn(async () => {}), remove: vi.fn(async () => {}) }
  const dataFolder = join(root, 'data')
  const openAddress = vi.fn<(address: string) => void>()
  const setup = await openSetup({ dataFolder, keeper, workspace: workspace.url, openAddress, shares: async () => (shares ?? []).map((name) => ({ name, path: join(root, name) })), ...more })
  ends.push(setup.close)

  let cookie = ''
  const ask = (method: string, place: string, { fields, headers = {} }: { fields?: Record<string, string | string[]>; headers?: Record<string, string> } = {}) =>
    new Promise<Reply>((resolve, reject) => {
      const url = new URL(place, new URL('/', setup.address))
      const body = new URLSearchParams(Object.entries(fields ?? {}).flatMap(([name, value]) => [value].flat().map((one) => [name, one]))).toString()
      const own = method === 'POST' ? { origin: url.origin, 'content-type': 'application/x-www-form-urlencoded' } : {}
      const request = http.request(url, { method, headers: { 'accept-language': 'de', cookie, ...own, ...headers } }, (response) => {
        let page = ''
        response.setEncoding('utf8').on('data', (part: string) => (page += part))
        response.on('end', () => resolve({ status: response.statusCode ?? 0, location: response.headers.location ?? null, page, headers: response.headers }))
      })
      request.on('error', reject)
      request.end(method === 'POST' ? body : undefined)
    })
  const visit = async (address = setup.address): Promise<Reply> => {
    const reply = await ask('GET', address, { headers: { cookie: '' } })
    cookie = reply.headers['set-cookie']?.[0]?.split(';')[0] ?? cookie
    return reply
  }
  if (enters) await visit()
  const get = (place = '') => ask('GET', place)
  const post = (place: string, fields: Record<string, string | string[]> = {}) => ask('POST', place, { fields })
  return { root, workspace, keeper, openAddress, dataFolder, setup, visit, ask, get, post }
}

const named = { office: 'Berger Architekten' }
const status = { state: 'connected', since: '2025-03-05T08:00:00.000Z', pid: process.pid, version: '1.0.0', lastContactAt: null, problem: null, folders: [], reading: null }
const step = (reply: Reply) => reply.location?.split('/').at(-1)
const ticks = (page: string, name = 'hide') => [...page.matchAll(/name="(\w+)" value="([^"]*)"( checked)?/g)].filter(([, field]) => field === name).map(([, , value, ticked]) => (ticked ? `[x] ${value}` : `[ ] ${value}`))

describe('who may use the page', () => {
  test('the address lets one browser in, and nobody who reads it later', async () => {
    const { setup, visit, ask, get, post, root } = await opened({ enters: false })
    expect(new URL(setup.address).pathname.length).toBeGreaterThan(30)
    expect((await get()).status).toBe(403)
    const first = await visit()
    expect(first).toMatchObject({ status: 303, location: '/' })
    expect(first.headers['set-cookie']).toEqual([expect.stringMatching(/^setup-\d+=[\w-]{32}; Path=\/; HttpOnly; SameSite=Strict$/)])
    expect((await get()).status).toBe(200)

    const stranger = { headers: { cookie: '' } }
    const late = await ask('GET', setup.address, stranger)
    expect(late).toMatchObject({ status: 403, page: expect.stringContaining('gilt für einen Besuch') })
    expect(late.headers['set-cookie']).toBeUndefined()
    expect((await ask('POST', 'browse', { ...stranger, fields: { path: root } })).status).toBe(403)
    expect((await ask('POST', new URL(setup.address).pathname, { ...stranger, fields: { path: root } })).status).toBe(403)

    expect(await ask('GET', setup.address)).toMatchObject({ status: 303, location: '/' })
    expect(step(await post('browse', { path: root }))).toBe('folders')
  })

  test('nobody without the cookie, from another name, or from another page', async () => {
    const { setup, ask } = await opened()
    const { host } = new URL(setup.address)
    expect(host).toMatch(/^127\.0\.0\.1:\d+$/)
    expect((await ask('GET', '/')).status).toBe(200)
    for (const cookie of ['', `setup-${host.split(':')[1]}=${'A'.repeat(32)}`, 'setup=']) expect((await ask('GET', '/', { headers: { cookie } })).status).toBe(403)
    expect((await ask('GET', '/', { headers: { host: `attacker.example:${host.split(':')[1]}` } })).status).toBe(403)
    for (const other of ['https://attacker.example', 'null', '']) expect((await ask('POST', 'folders', { headers: { origin: other } })).status).toBe(403)
    expect((await ask('DELETE', 'folders')).status).toBe(403)
  })

  test('a visit under another name does not use the address up', async () => {
    const { setup, ask, visit } = await opened({ enters: false })
    expect((await ask('GET', setup.address, { headers: { host: 'attacker.example' } })).status).toBe(403)
    expect((await visit()).status).toBe(303)
  })

  test('somebody turned away still reads the page in its own letters', async () => {
    const { ask } = await opened()
    const stranger = { headers: { cookie: '' } }
    const { page } = await ask('GET', '/', stranger)
    const font = /href="(\/[^"]+\.woff2)"/.exec(page)![1]!
    expect(await ask('GET', font, stranger)).toMatchObject({ status: 200, page: expect.stringMatching(/^wOF2/) })
  })

  test('nothing is loaded from anywhere and nobody may frame it', async () => {
    const { get } = await opened()
    const { headers, page } = await get()
    expect(headers['content-security-policy']).toMatch(/default-src 'none'.*font-src 'self'.*frame-ancestors 'none'/)
    expect(page).not.toMatch(/(?:src|href)="https?:/)
    expect(await get('font.woff2')).toMatchObject({ status: 200, headers: { 'content-type': 'font/woff2' }, page: expect.stringMatching(/^wOF2/) })
  })

  test('what a folder is called cannot become part of the page', async () => {
    const { root, get, post } = await opened()
    const name = '<img src=x onerror=alert(1)>'
    mkdirSync(join(root, name))
    await post('browse', { path: join(root, name) })
    const { page } = await get()
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(page).not.toContain('<img')
  })
})

describe('from the window to the office', () => {
  test('three clicks: the shares that look like projects are chosen, the private names are ticked, the code came along', async () => {
    const { root, workspace, keeper, openAddress, dataFolder, setup, get, post } = await opened({ code: GOOD_CODE, shares: ['Projekte', 'Archiv', 'Buchhaltung'] })
    for (const project of ['2024_017 Lindengasse', '2025_003 Neubaugasse']) for (const part of ['Honorar', 'Pläne']) mkdirSync(join(root, 'Projekte', project, part))
    const [projects, archive, accounts] = ['Projekte', 'Archiv', 'Buchhaltung'].map((name) => join(root, name))

    await get('office')
    const first = (await get()).page
    expect(first).toMatch(new RegExp(`Berger Architekten</p><h1>Wo darf ${PRODUCT_NAME} nachsehen\\?`))
    expect(ticks(first, 'folder')).toEqual([`[x] ${projects}`, `[ ] ${archive}`, `[ ] ${accounts}`])
    expect(first, 'saving is settled later, on the page of the connected server').not.toContain('name="saves"')
    expect(first).toContain('3 Ordner, zuletzt ')
    expect(step(await post('folders', { do: 'next', folder: projects! }))).toBe('hidden')

    await get('hidden/names')
    const second = (await get('hidden')).page
    expect(ticks(second)).toEqual(['[x] Honorar', '[ ] Pläne'])
    expect(second).toContain('>Mit Berger Architekten verbinden<')
    expect(second, 'the press that connects shows the two halves of the mark').toMatch(/<button[^>]* data-meets /)
    expect(second).toMatch(/<div class="meeting"[^>]* hidden><div class="mark"/)
    expect(workspace.looks).toBe(1)
    expect(await post('hidden', { do: 'next', seen: 'yes', hide: 'Honorar', ...named })).toMatchObject({ status: 303, location: '/' })
    expect(keeper.install).toHaveBeenCalledOnce()
    expect(readConfig(dataFolder)).toMatchObject({ connection: { organizationName: 'Berger Architekten' }, folders: [{ name: 'Projekte', saves: false }], hidden: ['Honorar'] })

    const last = (await get()).page
    expect(last).toContain('Verbunden mit Berger Architekten')
    expect(last, 'the mark stands outside of what is asked for again, or its filling would start anew').toMatch(/<main class="arrival"><div class="mark".*?<\/svg><\/div><div data-later="\/doing">/)
    expect(last).toContain('<button class="button">Fenster schließen</button>')
    expect(last).toContain('<button class="text">Weiter zu Ihren Projekten</button>')
    expect(last).not.toContain(workspace.token)
    expect((await post('onward')).page).toContain('Fertig.')
    expect(openAddress).toHaveBeenCalledExactlyOnceWith(`${workspace.url}/app/organization/file-server`)
    await expect(setup.finished).resolves.toBeUndefined()
  })

  test('the last page counts what has been read, and stops asking once all of it is', async () => {
    const { root, dataFolder, keeper, get, post } = await opened({ code: GOOD_CODE, shares: ['Projekte'] })
    const reads = (files: number, waiting: number) =>
      writeFileSync(join(dataFolder, 'status.json'), JSON.stringify({ ...status, at: new Date(Date.now() + 1000).toISOString(), reading: { files, read: files - waiting, withoutText: 0, waiting } }))
    keeper.install.mockImplementation(async () => {
      reads(3677, 1505)
      return { wholeMachine: true }
    })
    await post('folders', { do: 'next', folder: join(root, 'Projekte') })
    await post('hidden', { do: 'next', seen: 'yes', ...named })
    const { page } = await get('doing')
    expect(page).toContain('2.172 von 3.677 Dateien gelesen')
    expect(page).toContain('data-again')
    reads(3677, 0)
    const done = (await get('doing')).page
    expect(done).toContain('>3.677 Dateien gelesen')
    for (const shown of [page, done]) expect(shown).toContain('Gelesen wird nur auf diesem Server.')
    expect(done).not.toContain('data-again')
  })

  test('without shares it asks where the projects are, and a folder found there is chosen', async () => {
    const { root, get, post } = await opened()
    expect((await get()).page).toMatch(new RegExp(`Wo liegen die Projekte Ihres Büros\\?</h1><p class="lead">${PRODUCT_NAME} sieht nur, was Sie auswählen\\.`))
    expect((await get(`browse?folder=${encodeURIComponent(root)}`)).page).toMatch(/Archiv[\s\S]*Projekte/)
    expect(step(await post('browse', { path: `"${join(root, 'Archiv')}"` }))).toBe('folders')
    expect(ticks((await get()).page, 'folder')).toEqual([`[x] ${join(root, 'Archiv')}`])
  })

  test('nothing chosen goes no further', async () => {
    const { get, post } = await opened({ shares: ['Archiv'] })
    expect((await post('folders', { do: 'next' })).page).toContain('Es ist noch kein Ordner ausgewählt.')
    expect(await get('code')).toMatchObject({ status: 303, location: '/' })
  })

  test('what was ticked stays ticked when two folders do not go together or another one is looked for', async () => {
    const { root, get, post } = await opened({ shares: ['Projekte', 'Projekte/2024_017 Lindengasse', 'Archiv'] })
    const [all, one, archive] = ['Projekte', 'Projekte/2024_017 Lindengasse', 'Archiv'].map((name) => join(root, name))
    await get()
    const { page } = await post('folders', { do: 'next', folder: [all!, one!], saves: one! })
    expect(page).toContain('liegen ineinander')
    expect(ticks(page, 'folder')).toEqual([`[x] ${all}`, `[x] ${one}`, `[ ] ${archive}`])
    expect(page.match(/name="saves" value="[^"]+"/g)).toEqual([`name="saves" value="${one}"`])
    expect(step(await post('folders', { do: 'browse', folder: archive!, saves: archive! }))).toBe('browse')
    expect((await get()).page.match(/name="saves" value="[^"]+"/g)).toEqual([`name="saves" value="${archive}"`])
    expect((await post('browse', { path: join(root, 'Projekt') })).page).toContain('gibt es auf diesem Server nicht')
  })

  test('without a code it is asked for, and a wrong one is explained where it was typed', async () => {
    const { root, workspace, keeper, get, post } = await opened({ shares: ['Projekte'] })
    await post('folders', { do: 'next', folder: join(root, 'Projekte') })
    expect(step(await post('hidden', { do: 'next', seen: 'yes' }))).toBe('code')
    expect((await get('code')).page).toContain('name="workspace"')
    const wrong = await post('code', { code: 'AAAAA-BBBBB-CCCCC-DDDDD', workspace: workspace.url })
    expect(wrong.page).toContain('Dieser Code gilt nicht.')
    expect(wrong.page).toContain('AAAAA-BBBBB-CCCCC-DDDDD')
    expect(keeper.install).not.toHaveBeenCalled()
    expect(await post('code', { code: GOOD_CODE, workspace: workspace.url })).toMatchObject({ status: 303, location: '/' })
  })

  test('a code that came along and is used up is explained too', async () => {
    const { root, post } = await opened({ code: 'AAAAA-BBBBB-CCCCC-DDDDD', shares: ['Projekte'] })
    await post('folders', { do: 'next', folder: join(root, 'Projekte') })
    const { page } = await post('hidden', { do: 'next', seen: 'yes' })
    expect(page).toContain('Dieser Code gilt nicht.')
    expect(page).toContain('name="code"')
  })

  test('a double click connects once', async () => {
    const { root, workspace, post } = await opened({ code: GOOD_CODE, shares: ['Archiv'] })
    await post('folders', { do: 'next', folder: join(root, 'Archiv') })
    const both = await Promise.all([1, 2].map(() => post('hidden', { do: 'next', seen: 'yes', ...named })))
    expect(both.map(({ location }) => location)).toEqual(['/', '/'])
    expect(workspace.connects).toHaveLength(1)
  })

  test('a service that cannot be set up is said, and tried again on request', async () => {
    const { root, workspace, keeper, get, post } = await opened()
    keeper.install.mockRejectedValueOnce(new Problem('service_refused', { said: 'Access is denied.' }))
    await post('browse', { path: join(root, 'Archiv') })
    await post('code', { code: GOOD_CODE, workspace: workspace.url })
    const { page } = await get()
    expect(page).toContain('Access is denied.')
    expect(page).toContain('Noch einmal versuchen')
    expect(page).not.toContain('Weiter zu Ihren Projekten')
    await post('service')
    expect((await get()).page).toContain('Weiter zu Ihren Projekten')
  })

  test('on Windows a folder on another device asks for an account, which goes to the service and nowhere else', async () => {
    const chosen = mkdtempSync(join(tmpdir(), 'file-server-setup-'))
    ends.push(() => rmSync(chosen, { recursive: true, force: true }))
    writeConfig(chosen, { connection: null, folders: [{ name: 'Projekte', path: '\\\\NAS\\Projekte', saves: false }], hidden: [], proxy: null })
    const { keeper, get, post } = await opened({ platform: 'win32', dataFolder: chosen, code: GOOD_CODE })
    expect(step(await post('hidden', { do: 'next', seen: 'yes' }))).toBe('account')
    await get('office')
    expect((await get('account')).page).toContain('>Mit Berger Architekten verbinden<')
    expect((await post('account', { do: 'next', name: 'BUERO\\dateien', password: '' })).page).toContain('Geben Sie Konto und Kennwort ein')
    expect(await post('account', { do: 'next', name: 'BUERO\\dateien', password: 'secret of the office', ...named })).toMatchObject({ status: 303, location: '/' })
    expect(keeper.install).toHaveBeenCalledWith({ name: 'BUERO\\dateien', password: 'secret of the office' })
    expect(JSON.stringify(readConfig(chosen))).not.toContain('secret of the office')
    expect((await get()).page).not.toContain('secret of the office')
  })

  test('the account goes with the network folder it was given for', async () => {
    const { root, keeper, get, post } = await opened({ platform: 'win32', code: GOOD_CODE })
    await post('browse', { path: '\\\\NAS\\Projekte' })
    await post('account', { do: 'next', name: 'dateien', password: 'x' })
    await post('browse', { path: join(root, 'Archiv') })
    await post('folders', { do: 'next', folder: join(root, 'Archiv') })
    await get('office')
    await post('hidden', { do: 'next', seen: 'yes', ...named })
    expect(keeper.install).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  test('a share this session cannot open leads to the account, and is chosen for it', async () => {
    const { root, keeper, dataFolder, get, post } = await opened({ platform: 'win32', code: GOOD_CODE })
    const share = '\\\\NAS\\Projekte'
    expect(await post('browse', { path: share })).toMatchObject({ status: 303, location: '/account' })
    const { page } = await get('account')
    expect(page).toContain('Windows-Konto auf diesem Server, mit demselben Namen und Kennwort')
    expect(page).not.toContain('NAS\\name')
    expect(page).toContain('href="/folders"')
    expect(step(await post('account', { do: 'next', name: 'dateien', password: 'x' }))).toBe('folders')
    expect(ticks((await get()).page, 'folder')).toEqual([`[x] ${share}\\`])
    expect(step(await post('browse', { path: join(root, 'Archiv') }))).toBe('folders')
    await get('office')
    expect(await post('hidden', { do: 'next', seen: 'yes', ...named })).toMatchObject({ status: 303, location: '/' })
    expect(keeper.install).toHaveBeenCalledWith({ name: 'dateien', password: 'x' })
    expect(readConfig(dataFolder).folders).toMatchObject([{ name: 'Projekte', path: `${share}\\` }, { name: 'Archiv' }])
  })

  test('on a Mac, set up for one person, the last page says how it serves the whole computer and which setting opens a closed folder', async () => {
    const { root, dataFolder, keeper, get, post } = await opened({ code: GOOD_CODE })
    const onMac = { program: '/Users/eva/.local/lib/file-server/file-server', forEverybody: 'sudo /Users/eva/.local/lib/file-server/file-server install' }
    keeper.install.mockImplementation(async () => {
      writeFileSync(join(dataFolder, 'status.json'), JSON.stringify({ ...status, at: new Date(Date.now() + 1000).toISOString(), folders: [{ name: 'Archiv', saves: false, problem: 'unreachable' }] }))
      return { wholeMachine: false, onMac }
    })
    await post('browse', { path: join(root, 'Archiv') })
    await post('hidden', { do: 'next', seen: 'yes', ...named })
    const { page } = await get()
    expect(page).toContain(`<kbd>${onMac.forEverybody}</kbd>`)
    expect(page).toContain(`Festplattenvollzugriff. Fügen Sie dort mit + und Befehl-Umschalt-G hinzu: ${onMac.program}<`)
    keeper.install.mockImplementation(async () => ({ wholeMachine: true, onMac }))
    await post('service')
    expect((await get()).page).not.toContain('<kbd>')
  })

  test('where nothing can be opened for the person, the last page links there', async () => {
    const { root, workspace, get, post } = await opened({ code: GOOD_CODE, openAddress: undefined })
    await post('browse', { path: join(root, 'Archiv') })
    await post('hidden', { do: 'next', seen: 'yes', ...named })
    expect((await get()).page).toContain(`href="${workspace.url}/app/organization/file-server"`)
    expect((await post('onward')).status).toBe(404)
  })

  test('the whole system is looked through, never offered to be shared', async () => {
    const { get, root } = await opened({ code: GOOD_CODE })
    const page = async (folder: string) => (await get(`browse?folder=${encodeURIComponent(folder)}`)).page
    expect(await page(root)).toContain(`name="path" value="${root}"`)
    expect(await page('/')).not.toContain('name="path" value="/"')
    expect((await get('browse')).page).not.toContain('name="path" value="/"')
  })

  test('what stands in the way from the start is all the window shows', async () => {
    const { get, post, setup } = await opened({ problem: new Problem('no_folder'), dataFolder: '' })
    for (const place of ['', 'folders', 'browse']) expect((await get(place)).page).toContain('Es ist noch kein Ordner ausgewählt.')
    await post('close')
    await expect(setup.finished).resolves.toBeUndefined()
  })
})

describe('whose code it is', () => {
  async function readyToConnect(more: Parameters<typeof opened>[0] = {}) {
    const all = await opened({ code: GOOD_CODE, shares: ['Archiv'], ...more })
    await all.post('folders', { do: 'next', folder: join(all.root, 'Archiv') })
    return all
  }

  test('the page never waits for the name, and is told it as soon as it is there', async () => {
    let answer: (() => void) | undefined
    const slow = await new FakeWorkspace().start()
    ends.push(() => slow.stop())
    slow.intercept = (_, response) => {
      answer = () => response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ organizationName: 'Berger Architekten' }))
      return true
    }
    const { get } = await opened({ code: GOOD_CODE, workspace: slow.url, shares: ['Archiv'] })
    expect((await get()).page).toContain('data-later="/office"></p><h1>')
    const later = get('office')
    await vi.waitFor(() => expect(answer).toBeDefined())
    answer!()
    expect((await later).page).toBe('<span>Berger Architekten</span>')
    expect((await get()).page).toContain('Berger Architekten</p><h1>')
  })

  test('nothing connects from a page that did not name the office, and the name is asked for once more', async () => {
    const { workspace, get, post } = await readyToConnect()
    await get('office')
    const { page } = await post('hidden', { do: 'next', seen: 'yes', office: '' })
    expect(page).toContain('<h1>Mit Berger Architekten verbinden?</h1>')
    expect(page).toContain('>Mit Berger Architekten verbinden<')
    expect(workspace.connects).toHaveLength(0)
    expect(await post('code', { code: GOOD_CODE, workspace: workspace.url, ...named })).toMatchObject({ status: 303, location: '/' })
    expect(workspace.connects).toHaveLength(1)
  })

  test('when it cannot be asked the page says so and connects nothing', async () => {
    const away = await new FakeWorkspace().start()
    ends.push(() => away.stop())
    away.failWith = { status: 503 }
    const { workspace, get, post } = await readyToConnect({ workspace: away.url })
    expect((await get('office')).page).toBe('')
    const { page } = await post('hidden', { do: 'next', seen: 'yes' })
    expect(page).toContain(`${PRODUCT_NAME} antwortet gerade nicht.`)
    expect(page).toContain(`>Mit ${PRODUCT_NAME} verbinden<`)
    expect((await post('code', { code: GOOD_CODE, workspace: workspace.url })).page).toContain('Mit Berger Architekten verbinden?')
    expect(workspace.connects).toHaveLength(0)
  })

  test('another code than the one the page named is named first, one typed from the start is not asked about', async () => {
    const { workspace, post } = await readyToConnect({ code: 'AAAAA-BBBBB-CCCCC-DDDDD' })
    expect((await post('code', { code: GOOD_CODE, workspace: workspace.url, office: 'Fremd Architekten' })).page).toContain('Mit Berger Architekten verbinden?')
    expect(workspace.connects).toHaveLength(0)
    expect(await post('code', { code: GOOD_CODE, workspace: workspace.url })).toMatchObject({ page: expect.stringContaining('Mit Berger Architekten verbinden?') })
    const typed = await readyToConnect({ code: undefined })
    expect(await typed.post('code', { code: GOOD_CODE, workspace: typed.workspace.url })).toMatchObject({ status: 303, location: '/' })
    expect(typed.workspace.looks).toBe(0)
  })
})

describe('what stays unseen', () => {
  async function chosen(more: Parameters<typeof opened>[0] = {}) {
    const all = await opened(more)
    for (const project of ['017 Lindengasse', '018 Huber', '019 Schule']) for (const part of ['99_Intern', ...(project < '019' ? ['Pläne & Skizzen'] : [])]) mkdirSync(join(all.root, 'Archiv', project, part), { recursive: true })
    await all.post('browse', { path: join(all.root, 'Archiv') })
    return all
  }

  test('a name of one\'s own joins the ticked ones, and all are kept before the server is connected', async () => {
    const { workspace, dataFolder, get, post } = await chosen()
    expect(ticks((await get('hidden/names')).page)).toEqual(['[x] 99_Intern', '[ ] Pläne &amp; Skizzen'])
    expect(step(await post('hidden', { do: 'add', seen: 'yes', hide: '99_Intern', name: ' Modelle ' }))).toBe('hidden')
    const { page } = await get('hidden')
    expect(ticks(page)).toEqual(['[x] 99_Intern', '[x] Modelle', '[ ] Pläne &amp; Skizzen'])
    expect(page).toMatch(/Modelle&ensp;<span class="muted small">noch keiner da/)

    let whenItAsked: string[] | undefined
    workspace.intercept = () => {
      whenItAsked = readConfig(dataFolder).hidden
      return false
    }
    expect(step(await post('hidden', { do: 'next', seen: 'yes', hide: ['99_Intern', 'Modelle'] }))).toBe('code')
    await post('code', { code: GOOD_CODE, workspace: workspace.url })
    expect(whenItAsked).toEqual(['99_Intern', 'Modelle'])
    expect(readConfig(dataFolder)).toMatchObject({ connection: { organizationName: 'Berger Architekten' }, hidden: ['99_Intern', 'Modelle'] })
  })

  test('a name that would hide nothing is refused, and the ticks stay', async () => {
    const { get, post } = await chosen()
    await get('hidden/names')
    const { page } = await post('hidden', { do: 'next', seen: 'yes', hide: '99_Intern', name: '017/99_*' })
    expect(page).toContain('ist kein Name eines Ordners')
    expect(ticks(page)[0]).toBe('[x] 99_Intern')
    expect(page).toContain('value="017/99_*"')
    expect((await post('hidden', { do: 'next', seen: 'yes', name: 'archiv' })).page).toContain('ist selbst ein freigegebener Ordner')
  })

  test('somebody faster than the disks is shown the names first, and connects nothing unseen', async () => {
    let found = (): void => {}
    const below = { named: new Map(), state: 'looking' as const, looked: new Promise<void>((resolve) => (found = resolve)) }
    vi.mocked(namesBelow).mockReturnValue(below)
    const { workspace, get, post } = await chosen({ code: GOOD_CODE })
    expect((await get('hidden')).page).toContain('data-later="/hidden/names"')
    const fast = post('hidden', { do: 'next' })
    found()
    expect(step(await fast)).toBe('hidden')
    vi.mocked(namesBelow).mockReset()
    expect(workspace.connects).toHaveLength(0)
  })

  test('on a connected server a change is kept at once', async () => {
    const { workspace, dataFolder, keeper, get, post } = await chosen()
    await post('code', { code: GOOD_CODE, workspace: workspace.url })
    expect(step(await post('hidden', { do: 'add', seen: 'yes', name: '99_Intern' }))).toBe('hidden')
    expect(readConfig(dataFolder).hidden).toEqual(['99_Intern'])
    expect(keeper.apply).toHaveBeenCalled()
    expect((await get()).page).toContain(`Sieht ${PRODUCT_NAME} nie</h2><p>99_Intern`)
    expect(step(await post('hidden', { do: 'next', seen: 'yes' }))).toBe('?saved')
    expect(readConfig(dataFolder)).toMatchObject({ connection: { organizationName: 'Berger Architekten' }, hidden: [] })
  })
})

test('afterwards the same page shows how it is doing, changes folders and disconnects', async () => {
  const first = await opened()
  const projects = join(first.root, 'Projekte')
  await first.post('browse', { path: projects })
  await first.post('code', { code: GOOD_CODE, workspace: first.workspace.url })
  const { get, post, keeper } = await opened({ dataFolder: first.dataFolder })
  expect((await get()).page).toMatch(/Das Programm läuft gerade nicht\.[\s\S]*Programm starten/)
  await post('folders', { do: 'save', folder: projects, saves: projects })
  expect(readConfig(first.dataFolder).folders).toMatchObject([{ name: 'Projekte', saves: true }])
  expect(keeper.apply).toHaveBeenCalled()
  expect((await get('?saved')).page).toContain('Ihre Änderungen sind gespeichert.')
  writeFileSync(join(first.dataFolder, 'status.json'), JSON.stringify({ ...status, at: new Date().toISOString() }))
  expect((await get()).page).toContain('Verbunden mit Berger Architekten.')
  expect((await get('disconnect')).page).toContain('Verbindung trennen?')
  expect((await post('disconnect')).page).toMatch(/Der Server ist getrennt\.[\s\S]*href="\/remove">Programm entfernen</)
  expect((await get('remove')).page).toContain('Programm entfernen?')
  expect(first.workspace.left).toBe(true)
  expect(readConfig(first.dataFolder).connection).toBeNull()
})

describe('how it is doing, on the page of a connected server', () => {
  async function connectedBefore(over: object) {
    const { dataFolder, root } = await opened()
    writeConfig(dataFolder, { ...readConfig(dataFolder), folders: [{ name: 'Projekte', path: join(root, 'Projekte'), saves: false }], connection: { workspace: 'https://office.example', organizationName: 'Berger Architekten', token: 'x'.repeat(43), connectedAt: status.since } })
    writeFileSync(join(dataFolder, 'status.json'), JSON.stringify({ ...status, at: new Date().toISOString(), ...over }))
    return { ...(await opened({ dataFolder })), dataFolder }
  }

  test('what keeps it away is named with what to do, not only that it is away', async () => {
    const { get } = await connectedBefore({ state: 'away', problem: { kind: 'proxy', details: {} } })
    const { page } = await get('doing')
    expect(page).toContain('Der Proxy Ihres Büros lässt die Verbindung nicht zu.')
    expect(page).toContain('versucht es von selbst weiter')
    expect(page).not.toContain('Zugang zum Internet')
  })

  test('a cause only a later version knows falls back to the usual words', async () => {
    const { get } = await connectedBefore({ state: 'away', problem: { kind: 'sunspots', details: {} } })
    expect((await get('doing')).page).toContain('Hat der Server Zugang zum Internet?')
  })

  test('settings nobody can read are not called a program that stands still', async () => {
    const { get } = await connectedBefore({ state: 'config', problem: { kind: 'config_broken', details: { path: '/data/config.json' } } })
    expect((await get('doing')).page).toContain('Die Einstellungen des Programms sind nicht lesbar.')
  })

  test('it shows how far the reading is, and either that there is nothing to do or which folder it cannot open', async () => {
    const reading = { files: 100, read: 40, withoutText: 0, waiting: 60 }
    const shown = async (problem: 'unreachable' | null): Promise<string> => (await (await connectedBefore({ folders: [{ name: 'Archiv', saves: false, problem }], reading })).get('doing')).page
    const [open, closed] = [await shown(null), await shown('unreachable')]
    for (const page of [open, closed]) expect(page).toContain('40 von 100 Dateien gelesen')
    expect(open).toContain('Hier ist nichts zu tun.')
    expect(open).not.toContain('nicht öffnen')
    expect(closed).toContain('kann „Archiv“ nicht öffnen')
    expect(closed).not.toContain('nichts zu tun')
  })

  test('a running program that is shut out of a network folder is given another account', async () => {
    const { dataFolder } = await connectedBefore({ folders: [{ name: 'Projekte', saves: false, problem: 'unreachable' }] })
    const folders = [{ name: 'Projekte', path: '\\\\NAS\\Projekte\\', saves: false }]
    expect((await (await opened({ platform: 'win32', dataFolder })).get('doing')).page).not.toContain('href="/account"')
    writeConfig(dataFolder, { ...readConfig(dataFolder), folders })
    const { keeper, get, post } = await opened({ platform: 'win32', dataFolder })
    expect((await get('doing')).page).toContain('href="/account"')
    expect((await get('account')).page).toContain('href="/"')
    expect(await post('account', { do: 'next', name: 'BUERO\\dateien', password: 'x' })).toMatchObject({ status: 303, location: '/' })
    expect(keeper.install).toHaveBeenCalledExactlyOnceWith({ name: 'BUERO\\dateien', password: 'x' })
  })

  test('what left the server stands apart from what was only looked up, newest first, and a name cannot pose as a line', async () => {
    const { dataFolder, get } = await connectedBefore({})
    expect((await get('looked')).page).toContain('Noch keine Datei und kein Text.')
    const looks = [
      { at: '2026-12-28T18:00:00Z', did: 'read', place: 'Projekte', files: ['alt.pdf'] },
      { at: '2026-12-28T18:01:00Z', did: 'sent', place: 'Projekte/<b>neu.dwg', bytes: 9 },
      { at: '2026-12-28T18:02:00Z', did: 'searched', place: 'Projekte', wording: 'T30', found: 0 },
      { at: '2026-12-28T18:03:00Z', did: 'listed', place: 'Projekte/a\nb' },
    ]
    mkdirSync(join(dataFolder, 'log'), { recursive: true })
    writeFileSync(join(dataFolder, 'log', 'looked-at.log'), looks.map((look) => `${JSON.stringify(look)}\n`).join(''))
    const { page } = await get('looked')
    const at = (words: string): number => page.indexOf(words)
    const order = ['&lt;b&gt;neu.dwg', 'Projekte/alt.pdf', 'Nachgesehen oder neu abgelegt', 'Projekte/a&lt;U+000A&gt;b', '„T30“'].map(at)
    expect(order).toEqual(order.toSorted((one, other) => one - other))
    expect(order[0]).toBeGreaterThan(0)
  })
})

describe('a later program opened on a connected server', () => {
  async function installed(version: string) {
    const first = await opened()
    await first.post('browse', { path: join(first.root, 'Projekte') })
    await first.post('code', { code: GOOD_CODE, workspace: first.workspace.url })
    writeFileSync(join(first.dataFolder, 'status.json'), JSON.stringify({ ...status, version, at: new Date().toISOString() }))
    return opened({ dataFolder: first.dataFolder })
  }

  test('renews the installed one once the person agrees, and keeps the connection and the folders', async () => {
    const { get, post, keeper, dataFolder } = await installed('0.0.9')
    const before = readConfig(dataFolder)
    const { page } = await get()
    expect(page).toContain('Das Programm erneuern?')
    expect(page).toContain('läuft Version 0.0.9')
    expect(keeper.install).not.toHaveBeenCalled()
    expect(await post('renew', { do: 'renew' })).toMatchObject({ status: 303, location: '/' })
    expect(keeper.install).toHaveBeenCalledExactlyOnceWith(undefined)
    expect(readConfig(dataFolder)).toEqual(before)
    expect((await get()).page).toContain('Verbunden mit Berger Architekten.')
  })

  test('changes nothing when the person does not want it, and is not asked about when it is no later', async () => {
    const { get, post, keeper } = await installed('0.0.9')
    await post('renew', { do: 'later' })
    expect((await get()).page).toContain('Verbindung trennen')
    await post('renew', { do: 'renew' })
    expect(keeper.install).not.toHaveBeenCalled()
    expect((await (await installed('99.0')).get()).page).not.toContain('erneuern?')
  })
})

test('the program is removed after a second yes: the office is told, and the page closes by itself', async () => {
  const { root, workspace, keeper, get, post, setup } = await opened()
  await post('browse', { path: join(root, 'Projekte') })
  await post('code', { code: GOOD_CODE, workspace: workspace.url })
  await post('folders', { do: 'save', folder: join(root, 'Projekte') })
  expect((await get()).page).toContain('href="/remove">Programm entfernen<')
  expect((await get('remove')).page).toMatch(/Programm entfernen\?[\s\S]*Ihre Dateien[\s\S]*Abbrechen/)
  expect(keeper.remove).not.toHaveBeenCalled()
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  try {
    expect((await post('remove')).page).toContain('Das Programm ist entfernt.')
    expect(workspace.left).toBe(true)
    expect(keeper.remove).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(60_000)
    await setup.finished
  } finally {
    vi.useRealTimers()
  }
})

test('it speaks English to an English browser and ends when the person is finished', async () => {
  const { ask, setup } = await opened({ shares: ['Archiv'] })
  expect((await ask('GET', '', { headers: { 'accept-language': 'en-GB' } })).page).toContain(`Where may ${PRODUCT_NAME} look?`)
  await ask('POST', 'close')
  await expect(setup.finished).resolves.toBeUndefined()
})
