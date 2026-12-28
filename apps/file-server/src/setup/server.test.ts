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
  const keeper = { install: vi.fn<Keeper['install']>(async () => ({ wholeMachine: true })), apply: vi.fn(async () => {}) }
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

const status = { state: 'connected', since: '2025-03-05T08:00:00.000Z', pid: process.pid, version: '1.0.0', lastContactAt: null, problem: null, folders: [], reading: null }
const step = (reply: Reply) => reply.location?.split('/').at(-1)
const ticks = (page: string, name = 'hide') => [...page.matchAll(new RegExp(`name="${name}" value="([^"]*)"( checked)?`, 'g'))].map(([, value, ticked]) => (ticked ? `[x] ${value}` : `[ ] ${value}`))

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

    const first = (await get()).page
    expect(first).toContain(`Wo darf ${PRODUCT_NAME} nachsehen?`)
    expect(ticks(first, 'folder')).toEqual([`[x] ${projects}`, `[ ] ${archive}`, `[ ] ${accounts}`])
    expect(ticks(first, 'saves')).toEqual([`[ ] ${projects}`, `[ ] ${archive}`, `[ ] ${accounts}`])
    expect(first).toContain('3 Ordner, zuletzt ')
    expect(first).toContain('Weiter mit einem Ordner')
    expect(step(await post('folders', { do: 'next', folder: projects! }))).toBe('hidden')

    await get('hidden/names')
    const second = (await get('hidden')).page
    expect(ticks(second)).toEqual(['[x] Honorar', '[ ] Pläne'])
    expect(second).toContain(`Mit ${PRODUCT_NAME} verbinden`)
    expect(await post('hidden', { do: 'next', seen: 'yes', hide: 'Honorar' })).toMatchObject({ status: 303, location: '/' })
    expect(keeper.install).toHaveBeenCalledOnce()
    expect(readConfig(dataFolder)).toMatchObject({ connection: { organizationName: 'Berger Architekten' }, folders: [{ name: 'Projekte', saves: false }], hidden: ['Honorar'] })

    const last = (await get()).page
    expect(last).toContain('Verbunden mit Berger Architekten')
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
    await post('hidden', { do: 'next', seen: 'yes' })
    const { page } = await get('doing')
    expect(page).toContain('2.172 von 3.677 Dateien gelesen')
    expect(page).toContain('data-again')
    reads(3677, 0)
    const done = (await get('doing')).page
    expect(done).toContain('>3.677 Dateien gelesen')
    expect(done).not.toContain('data-again')
  })

  test('without shares it asks where the projects are, and a folder found there is chosen', async () => {
    const { root, get, post } = await opened()
    expect((await get()).page).toContain('Wo liegen die Projekte Ihres Büros?')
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
    expect(ticks(page, 'saves')).toEqual([`[ ] ${all}`, `[x] ${one}`, `[ ] ${archive}`])
    expect(step(await post('folders', { do: 'browse', folder: archive!, saves: archive! }))).toBe('browse')
    expect(ticks((await get()).page, 'saves')).toEqual([`[ ] ${all}`, `[ ] ${one}`, `[x] ${archive}`])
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
    const both = await Promise.all([1, 2].map(() => post('hidden', { do: 'next', seen: 'yes' })))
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
    expect((await get('account')).page).toContain(`Mit ${PRODUCT_NAME} verbinden`)
    expect((await post('account', { do: 'next', name: 'BUERO\\dateien', password: '' })).page).toContain('Geben Sie Konto und Kennwort ein')
    expect(await post('account', { do: 'next', name: 'BUERO\\dateien', password: 'secret of the office' })).toMatchObject({ status: 303, location: '/' })
    expect(keeper.install).toHaveBeenCalledWith({ name: 'BUERO\\dateien', password: 'secret of the office' })
    expect(JSON.stringify(readConfig(chosen))).not.toContain('secret of the office')
    expect((await get()).page).not.toContain('secret of the office')
  })

  test('where nothing can be opened for the person, the last page links there', async () => {
    const { root, workspace, get, post } = await opened({ code: GOOD_CODE, openAddress: undefined })
    await post('browse', { path: join(root, 'Archiv') })
    await post('hidden', { do: 'next', seen: 'yes' })
    expect((await get()).page).toContain(`href="${workspace.url}/app/organization/file-server"`)
    expect((await post('onward')).status).toBe(404)
  })

  test('what stands in the way from the start is all the window shows', async () => {
    const { get, post, setup } = await opened({ problem: new Problem('no_folder'), dataFolder: '' })
    for (const place of ['', 'folders', 'browse']) expect((await get(place)).page).toContain('Es ist noch kein Ordner ausgewählt.')
    await post('close')
    await expect(setup.finished).resolves.toBeUndefined()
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
    expect(page).toMatch(/Modelle&ensp;<span class="muted small">nicht gefunden/)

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
  expect((await get('?saved')).page).toContain('Gespeichert.')
  writeFileSync(join(first.dataFolder, 'status.json'), JSON.stringify({ ...status, at: new Date().toISOString() }))
  expect((await get()).page).toContain('Verbunden mit Berger Architekten.')
  expect((await get('disconnect')).page).toContain('Verbindung trennen?')
  expect((await post('disconnect')).page).toContain('Der Server ist getrennt.')
  expect(first.workspace.left).toBe(true)
  expect(readConfig(first.dataFolder).connection).toBeNull()
})

test('it speaks English to an English browser and ends when the person is finished', async () => {
  const { ask, setup } = await opened({ shares: ['Archiv'] })
  expect((await ask('GET', '', { headers: { 'accept-language': 'en-GB' } })).page).toContain(`Where may ${PRODUCT_NAME} look?`)
  await ask('POST', 'close')
  await expect(setup.finished).resolves.toBeUndefined()
})
