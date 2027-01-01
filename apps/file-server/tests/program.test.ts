import { type ChildProcess, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { expect, onTestFinished, test, vi } from 'vitest'
import { folderArgument } from '../src/commands/folder-argument.ts'
import { HELPER_MARK } from '../src/helpers/role.ts'
import { FakeWorkspace, GOOD_CODE } from './fake-workspace.ts'
import { put, temporaryFolder } from './office.ts'
import { COMMAND, FIRST } from './command.ts'

/** The built program when `FILE_SERVER_PROGRAM` names one, otherwise its source. */
/** What a set-up machine has: its own data folder, no proxy, and no language but the one asked for. */
const environment = (data: string, language = 'en'): Record<string, string> => ({
  PATH: process.env.PATH ?? '',
  HOME: data,
  XDG_DATA_HOME: data,
  FILE_SERVER_DATA: join(data, 'settings'),
  LANG: language,
})

interface Ended {
  code: number | null
  out: string
  err: string
}

function begin(data: string, args: string[], language?: string, more: Record<string, string> = {}): { child: ChildProcess; ended: Promise<Ended> } {
  const child = spawn(COMMAND!, [...FIRST, ...args], { env: { ...environment(data, language), ...more }, stdio: ['ignore', 'pipe', 'pipe'] })
  onTestFinished(() => void child.kill('SIGKILL'))
  const told = { out: '', err: '' }
  child.stdout.on('data', (part: Buffer) => (told.out += part.toString()))
  child.stderr.on('data', (part: Buffer) => (told.err += part.toString()))
  return { child, ended: new Promise((resolve) => child.on('close', (code) => resolve({ code, ...told }))) }
}

const program = (data: string, ...args: string[]): Promise<Ended> => begin(data, args).ended

async function prepared(): Promise<{ data: string; projects: string; archive: string; fake: FakeWorkspace }> {
  const root = temporaryFolder()
  const [data, projects, archive] = [join(root, 'data'), join(root, 'Projekte'), join(root, 'Archiv')]
  put(projects, { 'Lindengasse/Türliste.txt': 'Türen T30 im Stiegenhaus', 'Lindengasse/Foto.jpg': Buffer.alloc(300_000, 7) })
  put(archive, { 'alt.txt': 'alt' })
  put(data, { 'settings/keep': '' })
  const fake = await new FakeWorkspace().start()
  onTestFinished(() => fake.stop())
  return { data, projects, archive, fake }
}

test('a folder is written as a name and a way, or only as a way', () => {
  expect(folderArgument('Projekte=/srv/Pro=jekte')).toEqual({ name: 'Projekte', path: '/srv/Pro=jekte' })
  expect(folderArgument('/srv/Projekte')).toEqual({ path: '/srv/Projekte' })
  expect(folderArgument(String.raw`\\nas\a=b`)).toEqual({ path: String.raw`\\nas\a=b` })
  expect(folderArgument(String.raw`Archiv=\\nas\Archiv`)).toEqual({ name: 'Archiv', path: String.raw`\\nas\Archiv` })
})

test('a wrong call says what is wrong, in the language of the system', async () => {
  const { data } = await prepared()
  expect(await program(data, 'nonsense')).toMatchObject({ code: 2, err: expect.stringContaining('no command “nonsense”') })
  expect(await begin(data, ['nonsense'], 'de_AT.UTF-8').ended).toMatchObject({ code: 2, err: expect.stringContaining('Den Befehl „nonsense“ gibt es nicht') })
  expect(await program(data, 'status', '--wrong')).toMatchObject({ code: 2 })
  expect(await program(data, 'connect', '--code', GOOD_CODE)).toMatchObject({ code: 2, err: expect.stringContaining('--folder') })
  expect(await program(data, 'mcp')).toMatchObject({ code: 2, err: expect.stringContaining('--folder') })
  expect(await program(data, 'status')).toMatchObject({ code: 3, err: expect.stringContaining('not connected') })
  expect(await program(data, 'disconnect')).toMatchObject({ code: 1 })
})

test('a wrong code connects nothing and an unsafe address gets no code', async () => {
  const { data, projects, fake } = await prepared()
  const folder = ['--folder', `Projekte=${projects}`]
  expect(await program(data, 'connect', '--code', 'AAAAA-AAAAA-AAAAA-AAAAA', '--workspace', fake.url, ...folder)).toMatchObject({ code: 1 })
  expect(fake.connected).toBe(false)
  expect(await program(data, 'connect', '--code', GOOD_CODE, '--workspace', 'http://archos.example', ...folder)).toMatchObject({ code: 1, err: expect.stringContaining('https') })
  expect(await program(data, 'status')).toMatchObject({ code: 3 })
})

test('from the code to the answer: connect, run, look, send, save, share more, be disconnected', async () => {
  const { data, projects, archive, fake } = await prepared()
  const connected = await program(data, 'connect', '--code', GOOD_CODE, '--workspace', fake.url, '--folder', `Projekte=${projects}`, '--saves', 'Projekte')
  expect(connected).toMatchObject({ code: 0, out: expect.stringContaining('Berger Architekten') })
  expect(connected.out + connected.err).not.toContain(fake.token)
  const config = join(data, 'settings', 'config.json')
  if (process.platform !== 'win32') expect(statSync(config).mode & 0o077).toBe(0)
  expect(await program(data, 'status')).toMatchObject({ code: 4 })

  const service = begin(data, ['run'])
  await vi.waitFor(async () => expect((await program(data, 'status')).code).toBe(0), { timeout: 15_000, interval: 500 })
  expect(await program(data, 'run')).toMatchObject({ code: 1, err: expect.stringContaining('already') })

  const listed = await fake.ask('list', { folder: 'Projekte/Lindengasse' }).answer
  expect(listed).toMatchObject({ outcome: 'completed', result: { total: 2, complete: true } })
  await expect(fake.ask('grep', { folder: 'Projekte', pattern: 'stiegenhaus' }).answer).resolves.toMatchObject({ result: { files: [{ path: 'Lindengasse/Türliste.txt' }] } })
  await expect(fake.ask('grep', { folder: 'Projekte', pattern: 'T30', output_mode: 'content' }).answer).resolves.toMatchObject({ result: { total: 1 } })
  await expect(fake.ask('read', { folder: 'Projekte', paths: ['Lindengasse/Türliste.txt'] }).answer).resolves.toMatchObject({ result: { files: [{ text: [{ text: 'Türen T30 im Stiegenhaus' }] }] } })
  await expect(fake.ask('list', { folder: 'Projekte/../data' }).answer).resolves.toMatchObject({ outcome: 'failed' })

  const photo = readFileSync(join(projects, 'Lindengasse/Foto.jpg'))
  const sent = fake.ask('send', { folder: 'Projekte', path: 'Lindengasse/Foto.jpg', max_bytes: 1_000_000 })
  await expect(sent.answer).resolves.toMatchObject({ result: { sha256: createHash('sha256').update(photo).digest('hex') } })
  expect(fake.received.get(sent.id)?.equals(photo)).toBe(true)

  const protocol = Buffer.from('Protokoll der Baubesprechung')
  const told = { size: protocol.byteLength, sha256: createHash('sha256').update(protocol).digest('hex') }
  fake.offerNext = protocol
  await expect(fake.ask('save', { folder: 'Projekte', path: 'Lindengasse/Protokoll.txt', ...told }).answer).resolves.toMatchObject({ outcome: 'completed' })
  expect(readFileSync(join(projects, 'Lindengasse/Protokoll.txt')).equals(protocol)).toBe(true)

  expect(await program(data, 'folders', 'add', `Archiv=${archive}`)).toMatchObject({ code: 0 })
  await vi.waitFor(() => expect(fake.syncs.at(-1)?.folders.map(({ name }) => name)).toEqual(['Projekte', 'Archiv']), { timeout: 10_000 })
  await expect(fake.ask('save', { folder: 'Archiv', path: 'neu.txt', ...told }).answer).resolves.toMatchObject({ outcome: 'failed', error: { code: 'refused' } })
  expect(existsSync(join(archive, 'neu.txt'))).toBe(false)
  expect(await program(data, 'folders', 'remove', 'Archiv')).toMatchObject({ code: 0 })
  expect((await program(data, 'folders')).out).toMatch(/Projekte.*for new files too/)

  const status = JSON.parse((await program(data, 'status', '--json')).out) as Record<string, unknown>
  expect(status).toMatchObject({ running: true, organizationName: 'Berger Architekten', workspace: fake.url, folders: [{ name: 'Projekte', saves: true, problem: null }] })
  expect(JSON.stringify(status)).not.toContain(fake.token)

  const left = (await program(data, 'log')).out
  for (const line of [/searched +Projekte +“stiegenhaus” +1 found$/m, /quoted +Projekte\/Lindengasse\/Türliste\.txt$/m, /read +Projekte\/Lindengasse\/Türliste\.txt$/m, /sent +Projekte\/Lindengasse\/Foto\.jpg +300 kB$/m, /saved +Projekte\/Lindengasse\/Protokoll\.txt +28 B$/m]) expect(left).toMatch(line)
  expect((await program(data, 'log', 'foto')).out.trim().split('\n')).toHaveLength(1)
  expect((await program(data, 'log', '-n', '2')).out.trim().split('\n')).toHaveLength(2)

  fake.revoke()
  await vi.waitFor(async () => expect(await program(data, 'status')).toMatchObject({ code: 3, out: expect.stringContaining('disconnected in') }), { timeout: 15_000, interval: 500 })
  const log = readFileSync(join(data, 'settings/log/file-server.log'), 'utf8')
  expect(log).toContain('link.revoked')
  expect(log).not.toMatch(/Lindengasse|Türliste|Foto|Protokoll|Stiegenhaus/)
  for (const secret of [fake.token, GOOD_CODE]) expect(log).not.toContain(secret)

  service.child.kill('SIGTERM')
  expect(await service.ended).toMatchObject({ code: 0 })
}, 120_000)

test('connect names the next step, unless the installer takes it', async () => {
  const { data, projects, fake } = await prepared()
  const args = ['connect', '--code', GOOD_CODE, '--workspace', fake.url, '--folder', `Projekte=${projects}`]
  expect((await program(data, ...args)).out).toContain('file-server install')
  expect((await begin(data, args, 'en', { FILE_SERVER_INSTALLS_NEXT: 'yes' }).ended).out).not.toContain('file-server install')
})

test('folders that stay with the office: named before or after connecting, shown, and gone from every answer while the program runs', async () => {
  const { data, projects, fake } = await prepared()
  put(projects, { 'Lindengasse/99_Intern/Honorar.txt': 'Honorar Stiegenhaus', 'Lindengasse/Personal/Huber.txt': 'Huber Stiegenhaus' })
  expect(await program(data, 'folders', 'hide', '99_*')).toMatchObject({ code: 1, err: expect.stringContaining('not the name of a folder') })
  expect(await program(data, 'folders', 'hide', '99_Intern')).toMatchObject({ code: 0, out: expect.stringContaining('Hidden: 99_Intern') })
  expect(await program(data, 'connect', '--code', GOOD_CODE, '--workspace', fake.url, '--folder', `Projekte=${projects}`, '--hide', 'Entwurf')).toMatchObject({ code: 0 })
  expect(JSON.parse((await program(data, 'status', '--json')).out)).toMatchObject({ hidden: ['99_Intern', 'Entwurf'] })
  expect((await program(data, 'status')).out).toMatch(/^Hidden +99_Intern, Entwurf$/m)

  begin(data, ['run'])
  const found = async () => {
    const { result } = (await fake.ask('grep', { folder: 'Projekte', pattern: 'stiegenhaus' }).answer) as { result?: { files: { path: string }[] } }
    return result?.files.map(({ path }) => path)
  }
  expect(await found()).toEqual(['Lindengasse/Personal/Huber.txt', 'Lindengasse/Türliste.txt'])
  expect(await program(data, 'folders', 'hide', 'personal')).toMatchObject({ code: 0, out: 'Hidden: personal. Found in Lindengasse.\n' })
  expect(await program(data, 'folders', 'hide', 'Entwrf')).toMatchObject({ code: 0, out: 'No folder in the top three levels is called “Entwrf”.\nThe name is noted: should such a folder be added, it stays hidden.\n' })
  await vi.waitFor(async () => expect(await found()).toEqual(['Lindengasse/Türliste.txt']), { timeout: 15_000, interval: 500 })

  expect(await program(data, 'folders', 'unhide', 'Other')).toMatchObject({ code: 1, err: expect.stringContaining('“Other” is not hidden') })
  expect(await program(data, 'folders', 'unhide', 'PERSONAL')).toMatchObject({ code: 0 })
  expect(await program(data, 'folders', 'hide', 'Projekte')).toMatchObject({ code: 1, err: expect.stringContaining('itself a shared folder') })
  expect((await program(data, 'folders')).out).toMatch(/^Hidden +99_Intern, Entwurf, Entwrf\n$/m)
}, 60_000)

test('settings of its own never touch the service that is installed for others', async () => {
  const { data, projects, fake } = await prepared()
  const calls = join(data, 'calls')
  put(data, { 'bin/systemctl': `#!/bin/sh\necho "$@" >> '${calls}'\n`, '.config/systemd/user/file-server.service': 'Environment="FILE_SERVER_DATA=/srv/other"\n' })
  chmodSync(join(data, 'bin/systemctl'), 0o755)
  const own = (...args: string[]) => begin(data, args, 'en', { PATH: `${join(data, 'bin')}:${process.env.PATH}` }).ended
  expect(await own('connect', '--code', GOOD_CODE, '--workspace', fake.url, '--folder', `Projekte=${projects}`)).toMatchObject({ code: 0 })
  expect(await own('folders', 'hide', 'Personal')).toMatchObject({ code: 0 })
  expect(await own('folders', 'remove', 'Projekte')).toMatchObject({ code: 0 })
  for (const command of [['install'], ['uninstall', '--yes']]) expect(await own(...command)).toMatchObject({ code: 1, err: expect.stringContaining('/srv/other') })
  expect(existsSync(calls)).toBe(false)
  expect(fake.left).toBe(false)
})

test('without rights to its settings, status names the command that has them', async () => {
  const { data, projects, fake } = await prepared()
  if (process.getuid?.() === 0) return
  await program(data, 'connect', '--code', GOOD_CODE, '--workspace', fake.url, '--folder', `Projekte=${projects}`)
  chmodSync(join(data, 'settings/config.json'), 0)
  expect(await program(data, 'status', '--json')).toMatchObject({ code: 6, out: '', err: expect.stringContaining('sudo file-server status --json') })
})

test('to disconnect takes the key back on both sides', async () => {
  const { data, projects, fake } = await prepared()
  await program(data, 'connect', '--code', GOOD_CODE, '--workspace', fake.url, '--folder', `Projekte=${projects}`)
  expect(await program(data, 'disconnect')).toMatchObject({ code: 0, err: '' })
  expect(fake.left).toBe(true)
  expect(readFileSync(join(data, 'settings/config.json'), 'utf8')).not.toContain(fake.token)
  expect((await program(data, 'folders')).out).toContain('Projekte')
})

test('any MCP client can use the folders without a workspace', async () => {
  const { data, projects } = await prepared()
  put(projects, { 'Lindengasse/99_Intern/Türen.txt': 'Türen T30' })
  const [lists, unused] = [join(data, 'settings/mcp'), join(data, 'settings/mcp/unused')]
  mkdirSync(unused, { recursive: true })
  utimesSync(unused, 0, 0)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({ command: COMMAND!, args: [...FIRST, 'mcp', '--folder', projects, '--hide', '99_intern'], env: environment(data) }))
  onTestFinished(() => client.close())
  const offered = (await client.listTools()).tools.map(({ name }) => name)
  expect(offered).toEqual(['list', 'glob', 'grep', 'read'])
  expect([...client.getInstructions()!.matchAll(/with `(\w+)`/g)].map(([, name]) => name)).toEqual(offered)
  expect(readdirSync(lists)).toHaveLength(1)
  const found = await client.callTool({ name: 'glob', arguments: { folder: 'Projekte', pattern: '*tuer*' } })
  expect(found.structuredContent).toMatchObject({ files: [{ path: 'Lindengasse/Türliste.txt' }] })
})

test('it answers from a place it may not come back to, such as the home of another account', async () => {
  const { data, projects } = await prepared()
  const closed = join(data, 'closed')
  mkdirSync(closed)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({ command: COMMAND!, args: [...FIRST, 'mcp', '--folder', projects], env: environment(data), cwd: closed }))
  onTestFinished(() => client.close())
  chmodSync(closed, 0)
  onTestFinished(() => chmodSync(closed, 0o755))
  expect(await client.callTool({ name: 'list', arguments: { folder: 'Projekte/Lindengasse' } })).toMatchObject({ structuredContent: { total: 2 } })
})

test.each(['', 'look', 'service'])('a process marked as a helper (“%s”) that nobody asked for ends at once', async (role) => {
  const { data } = await prepared()
  expect(await begin(data, ['run'], 'en', { [HELPER_MARK]: role }).ended).toEqual({ code: 64, out: '', err: '' })
  expect(existsSync(join(data, 'settings/status.json'))).toBe(false)
})
