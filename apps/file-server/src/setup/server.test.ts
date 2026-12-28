import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { FakeWorkspace, GOOD_CODE } from '../../tests/fake-workspace.ts'
import { readConfig, writeConfig } from '../config/config.ts'
import { Problem } from '../config/problem.ts'
import { type Keeper, openSetup, type SetupOptions } from './server.ts'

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

async function opened(more: Partial<SetupOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'file-server-setup-'))
  ends.push(() => rmSync(root, { recursive: true, force: true }))
  for (const folder of ['Projekte/2024_017 Lindengasse', 'Projekte/2025_003 Neubaugasse', 'Archiv']) mkdirSync(join(root, folder), { recursive: true })
  writeFileSync(join(root, 'Projekte/2024_017 Lindengasse/S-101.pdf'), 'x')
  writeFileSync(join(root, 'Projekte/Thumbs.db'), 'x')
  const workspace = await new FakeWorkspace().start()
  ends.push(() => workspace.stop())
  const keeper = { install: vi.fn<Keeper['install']>(async () => ({ wholeMachine: true })), apply: vi.fn(async () => {}) }
  const dataFolder = join(root, 'data')
  const setup = await openSetup({ dataFolder, keeper, workspace: workspace.url, ...more })
  ends.push(setup.close)

  const ask = (method: string, place: string, { fields, headers = {} }: { fields?: Record<string, string | string[]>; headers?: Record<string, string> } = {}) =>
    new Promise<Reply>((resolve, reject) => {
      const url = new URL(place, setup.address)
      const body = new URLSearchParams(Object.entries(fields ?? {}).flatMap(([name, value]) => [value].flat().map((one) => [name, one]))).toString()
      const own = method === 'POST' ? { origin: url.origin, 'content-type': 'application/x-www-form-urlencoded' } : {}
      const request = http.request(url, { method, headers: { 'accept-language': 'de', ...own, ...headers } }, (response) => {
        let page = ''
        response.setEncoding('utf8').on('data', (part: string) => (page += part))
        response.on('end', () => resolve({ status: response.statusCode ?? 0, location: response.headers.location ?? null, page, headers: response.headers }))
      })
      request.on('error', reject)
      request.end(method === 'POST' ? body : undefined)
    })
  const get = (place = '') => ask('GET', place)
  const post = (place: string, fields: Record<string, string | string[]> = {}) => ask('POST', place, { fields })
  return { root, workspace, keeper, dataFolder, setup, ask, get, post }
}

const step = (reply: Reply) => reply.location?.split('/').at(-1)

describe('who may use the page', () => {
  test('nobody without the secret, from another name, or from another page', async () => {
    const { setup, ask } = await opened()
    const { origin, host, pathname } = new URL(setup.address)
    expect(host).toMatch(/^127\.0\.0\.1:\d+$/)
    expect(pathname.length).toBeGreaterThan(30)
    expect((await ask('GET', setup.address)).status).toBe(200)
    expect((await ask('GET', `${origin}/`)).status).toBe(403)
    expect((await ask('GET', `${origin}/${'A'.repeat(32)}/`)).status).toBe(403)
    expect((await ask('GET', setup.address, { headers: { host: `attacker.example:${host.split(':')[1]}` } })).status).toBe(403)
    for (const other of ['https://attacker.example', 'null', '']) expect((await ask('POST', 'folders', { headers: { origin: other } })).status).toBe(403)
    expect((await ask('DELETE', 'folders')).status).toBe(403)
  })

  test('nothing is loaded from anywhere and nobody may frame it', async () => {
    const { get } = await opened()
    const { headers, page } = await get()
    expect(headers['content-security-policy']).toMatch(/default-src 'none'.*frame-ancestors 'none'/)
    expect(page).not.toMatch(/(?:src|href)="https?:/)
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

describe('step by step', () => {
  test('folders, code, done', async () => {
    const { root, workspace, keeper, dataFolder, get, post } = await opened()
    expect((await get()).page).toContain('In welche Ordner darf')
    expect((await get(`browse?at=${encodeURIComponent(root)}`)).page).toMatch(/Archiv[\s\S]*Projekte/)
    expect(step(await post('browse', { path: join(root, 'Projekte') }))).toBe('folders')
    await post('browse', { path: `"${join(root, 'Archiv')}"` })
    expect(step(await post('folders', { do: 'next', saves: 'Archiv' }))).toBe('code')

    const wrong = await post('code', { code: 'AAAAA-BBBBB-CCCCC-DDDDD', workspace: workspace.url })
    expect(wrong.page).toContain('Dieser Code gilt nicht.')
    expect(wrong.page).toContain('AAAAA-BBBBB-CCCCC-DDDDD')
    expect(keeper.install).not.toHaveBeenCalled()

    expect(step(await post('code', { code: GOOD_CODE, workspace: workspace.url }))).toBe('done')
    expect(keeper.install).toHaveBeenCalledOnce()
    expect(readConfig(dataFolder)).toMatchObject({
      connection: { organizationName: 'Berger Architekten' },
      folders: [{ name: 'Projekte', saves: false }, { name: 'Archiv', saves: true }],
    })
    await vi.waitFor(async () => expect((await get('done')).page).toContain('1 Datei<'))
    const { page } = await get('done')
    expect(page).toContain('Verbunden mit Berger Architekten')
    expect(page).toContain('Darin: 2024_017 Lindengasse, 2025_003 Neubaugasse')
    expect(page).toContain('Dieser Ordner ist leer.')
    expect(page).not.toContain(workspace.token)
  })

  test('nothing chosen goes no further', async () => {
    const { get, post } = await opened()
    expect((await post('folders', { do: 'next' })).page).toContain('Es ist noch kein Ordner ausgewählt.')
    expect(step(await get('code'))).toBe('folders')
  })

  test('a folder can be taken back, a wrong one is explained', async () => {
    const { root, get, post } = await opened()
    await post('browse', { path: join(root, 'Projekte') })
    expect((await post('browse', { path: join(root, 'Projekte/2024_017 Lindengasse') })).page).toContain('liegen ineinander')
    expect((await post('browse', { path: join(root, 'Projekt') })).page).toContain('gibt es auf diesem Server nicht')
    await post('folders', { do: 'remove:0' })
    expect((await get()).page).not.toContain(join(root, 'Projekte'))
  })

  test('the code can be brought along, and a double click connects once', async () => {
    const { root, workspace, get, post } = await opened({ code: GOOD_CODE })
    await post('browse', { path: join(root, 'Archiv') })
    expect((await get('code')).page).toContain(`value="${GOOD_CODE}"`)
    const both = await Promise.all([1, 2].map(() => post('code', { code: GOOD_CODE, workspace: workspace.url })))
    expect(both.map(step)).toEqual(['done', 'done'])
    expect(workspace.connects).toHaveLength(1)
  })

  test('a service that cannot be set up is said, and tried again on request', async () => {
    const { root, workspace, keeper, get, post } = await opened()
    keeper.install.mockRejectedValueOnce(new Problem('service_refused', { said: 'Access is denied.' }))
    await post('browse', { path: join(root, 'Archiv') })
    await post('code', { code: GOOD_CODE, workspace: workspace.url })
    expect((await get('done')).page).toMatch(/startet noch nicht von selbst[\s\S]*Access is denied\./)
    await post('service')
    expect((await get('done')).page).toContain('Läuft von selbst weiter')
  })

  test('on Windows a folder on another device asks for an account, which goes to the service and nowhere else', async () => {
    const chosen = mkdtempSync(join(tmpdir(), 'file-server-setup-'))
    ends.push(() => rmSync(chosen, { recursive: true, force: true }))
    writeConfig(chosen, { connection: null, folders: [{ name: 'Projekte', path: '\\\\NAS\\Projekte', saves: false }], proxy: null })
    const { workspace, keeper, get, post } = await opened({ platform: 'win32', dataFolder: chosen })
    expect(step(await post('folders', { do: 'next' }))).toBe('account')
    expect((await post('account', { do: 'next', name: 'BUERO\\archos', password: '' })).page).toContain('Geben Sie Konto und Kennwort ein')
    expect(step(await post('account', { do: 'next', name: 'BUERO\\archos', password: 'secret of the office' }))).toBe('code')
    await post('code', { code: GOOD_CODE, workspace: workspace.url })
    expect(keeper.install).toHaveBeenCalledWith({ name: 'BUERO\\archos', password: 'secret of the office' })
    expect(JSON.stringify(readConfig(chosen))).not.toContain('secret of the office')
    expect((await get('done')).page).not.toContain('secret of the office')
  })
})

test('afterwards the same page shows how it is doing, changes folders and disconnects', async () => {
  const first = await opened()
  await first.post('browse', { path: join(first.root, 'Projekte') })
  await first.post('code', { code: GOOD_CODE, workspace: first.workspace.url })
  const { get, post, keeper } = await opened({ dataFolder: first.dataFolder })
  expect((await get()).page).toMatch(/Dieser Server und Berger Architekten[\s\S]*läuft gerade nicht/)
  await post('folders', { do: 'save', saves: 'Projekte' })
  expect(readConfig(first.dataFolder).folders).toMatchObject([{ name: 'Projekte', saves: true }])
  expect(keeper.apply).toHaveBeenCalled()
  expect((await get('disconnect')).page).toContain('Verbindung trennen?')
  expect((await post('disconnect')).page).toContain('Der Server ist getrennt.')
  expect(first.workspace.left).toBe(true)
  expect(readConfig(first.dataFolder).connection).toBeNull()
})

test('it speaks English to an English browser and ends when the person is finished', async () => {
  const { ask, setup } = await opened()
  expect((await ask('GET', '', { headers: { 'accept-language': 'en-GB' } })).page).toContain('Which folders may')
  await ask('POST', 'close')
  await expect(setup.finished).resolves.toBeUndefined()
})
