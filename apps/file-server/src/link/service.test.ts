import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { FakeWorkspace, GOOD_CODE } from '../../tests/fake-workspace.ts'
import { configPath, readConfig, withFolder, withFolders, writeConfig } from '../config/config.ts'
import { machineId } from '../config/machine.ts'
import type { FileServer, ServerOptions } from '../server.ts'
import { connectServer, disconnectServer } from './connect.ts'
import { logPath } from './log.ts'
import { runService } from './service.ts'
import { isRunning, readStatus, type UpdateNews } from './status.ts'

const ends: (() => unknown)[] = []
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end()
})

const PATIENCE = { timeout: 15_000, interval: 50 }

async function office() {
  const root = mkdtempSync(join(tmpdir(), 'file-server-service-'))
  ends.push(() => rmSync(root, { recursive: true, force: true }))
  for (const name of ['Projekte', 'Archiv']) mkdirSync(join(root, name))
  const workspace = await new FakeWorkspace().start()
  ends.push(() => workspace.stop())
  return { root, workspace, dataFolder: join(root, 'data'), folders: withFolders([{ path: join(root, 'Projekte') }]) }
}

let stopped = 0
let waiting = 2
const answering = ({ folders }: ServerOptions): FileServer => ({
  callTool: async (name, args) => ({ name, args, sees: folders.map(({ name }) => name) }),
  folders: async () => folders.map(({ name, saves }) => ({ name, saves, problem: null })),
  foldersAsFound: () => folders.map(({ name, saves }) => ({ name, saves, problem: null })),
  reading: () => ({ files: 3, read: 3 - waiting, withoutText: 0, waiting }),
  serveStdio: async () => {},
  stop: async () => void (stopped += 1),
})

function running(dataFolder: string, endedWaitMs?: number, startServer = answering, updateNews?: () => UpdateNews) {
  const stop = new AbortController()
  const ended = runService({ dataFolder, startServer, signal: stop.signal, endedWaitMs, updateNews })
  ends.push(async () => {
    stop.abort()
    await ended
  })
}

test('a wrong code connects nothing and keeps the chosen folders', async () => {
  const { workspace, dataFolder, folders } = await office()
  await expect(connectServer({ dataFolder, workspace: workspace.url, code: 'AAAAA-BBBBB-CCCCC-DDDDD', folders })).rejects.toMatchObject({ kind: 'code' })
  await expect(connectServer({ dataFolder, workspace: workspace.url, code: 'AAAAA', folders })).rejects.toMatchObject({ kind: 'code_missing' })
  expect(workspace.connects).toHaveLength(1)
  expect(readConfig(dataFolder)).toMatchObject({ connection: null, folders })
})

test('a code is not spent when the key could not be kept', async () => {
  const { root, workspace, folders } = await office()
  if (process.getuid?.() === 0) return
  mkdirSync(join(root, 'closed'), { mode: 0o500 })
  await expect(connectServer({ dataFolder: join(root, 'closed'), workspace: workspace.url, code: GOOD_CODE, folders })).rejects.toMatchObject({ kind: 'no_rights' })
  expect(workspace.connects).toHaveLength(0)
})

test('from the code to an answered call, with a status and a log that give nothing away', async () => {
  const { workspace, dataFolder, folders } = await office()
  running(dataFolder)
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('not_connected'), PATIENCE)
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE.toLowerCase().replaceAll('-', ' '), folders })
  expect(workspace.connects).toEqual([{ protocol: 1, code: GOOD_CODE, machine: machineId(dataFolder), name: hostname().split('.')[0], platform: 'linux', version: expect.any(String), folders: [{ name: 'Projekte', saves: false }] }])
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('connected'), PATIENCE)
  await expect(workspace.ask('list', { folder: 'Projekte', path: 'Kündigung Huber' }).answer).resolves.toMatchObject({ outcome: 'completed', result: { sees: ['Projekte'] } })
  const status = readStatus(dataFolder)
  expect(isRunning(status)).toBe(true)
  expect(status).toMatchObject({ folders: [{ name: 'Projekte' }], reading: { files: 3 }, problem: null })
  await vi.waitFor(() => expect(readFileSync(logPath(dataFolder), 'utf8')).toContain('call.answered'), PATIENCE)
  const log = readFileSync(logPath(dataFolder), 'utf8')
  for (const secret of ['Huber', workspace.token, GOOD_CODE]) expect(log).not.toContain(secret)
})

test('the workspace hears why an update did not arrive, and nothing of where it was to lie', async () => {
  const { workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  running(dataFolder, undefined, answering, () => ({ version: '0.2.0', state: 'stuck', problem: { kind: 'update_failed', details: { host: 'downloads.example.com', reason: 'ENOSPC', path: '/volume1/Huber' } } }))
  await vi.waitFor(() => expect(workspace.syncs.at(-1)?.update).toEqual({ version: '0.2.0', state: 'stuck', problem: 'update_failed', host: 'downloads.example.com' }), PATIENCE)
})

test('whoever watches the setup sees the reading go on, long before the next sign of life', async () => {
  const { workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  ends.push(() => (waiting = 2))
  running(dataFolder)
  await vi.waitFor(() => expect(readStatus(dataFolder)).toMatchObject({ state: 'connected', reading: { waiting: 2 } }), PATIENCE)
  waiting = 0
  await vi.waitFor(() => expect(readStatus(dataFolder)?.reading?.waiting).toBe(0), { timeout: 6_000, interval: 50 })
})

test('a folder shared later is there without a restart, and leaving stops the asking', async () => {
  const { root, workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  running(dataFolder)
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('connected'), PATIENCE)
  writeConfig(dataFolder, { ...readConfig(dataFolder), folders: withFolder(folders, { path: join(root, 'Archiv'), saves: true }) })
  await vi.waitFor(() => expect(workspace.syncs.at(-1)?.folders).toEqual([{ name: 'Projekte', saves: false, problem: null }, { name: 'Archiv', saves: true, problem: null }]), PATIENCE)
  await expect(disconnectServer(dataFolder)).resolves.toBe(true)
  expect(workspace.left).toBe(true)
  expect(readFileSync(configPath(dataFolder), 'utf8')).not.toContain(workspace.token)
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('not_connected'), PATIENCE)
})

test('a question under way while a folder is hidden is answered as the office wants it now', async () => {
  const { workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  let underWay = false
  running(dataFolder, undefined, (options) => ({
    ...answering(options),
    callTool: async () => {
      if (options.hidden.length > 0) return { hidden: options.hidden }
      underWay = true
      return new Promise(() => {})
    },
  }))
  const { answer } = workspace.ask('grep', { folder: 'Projekte', pattern: 'Huber' })
  await vi.waitFor(() => expect(underWay).toBe(true), PATIENCE)
  writeConfig(dataFolder, { ...readConfig(dataFolder), hidden: ['Personal'] })
  await expect(answer).resolves.toMatchObject({ outcome: 'completed', result: { hidden: ['Personal'] } })
})

test('a server disconnected in the workspace says so, and a new code brings it back', async () => {
  const { workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  running(dataFolder)
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('connected'), PATIENCE)
  workspace.revoke()
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('revoked'), PATIENCE)
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('connected'), PATIENCE)
})

test('an ended connection rests, is tried again by itself and takes up its work', async () => {
  const { workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  running(dataFolder, 1_000)
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('connected'), PATIENCE)
  const before = stopped
  workspace.revoke()
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('revoked'), PATIENCE)
  expect(stopped).toBe(before + 1)
  workspace.connected = true
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('connected'), PATIENCE)
  await expect(workspace.ask('list', { folder: 'Projekte' }).answer).resolves.toMatchObject({ outcome: 'completed' })
})

test('the same machine is known by one id, however often it is connected', async () => {
  const { workspace, dataFolder, folders } = await office()
  const other = await office()
  const connect = (into: string) => connectServer({ dataFolder: into, workspace: workspace.url, code: GOOD_CODE, folders })
  await connect(dataFolder)
  await disconnectServer(dataFolder)
  await connect(dataFolder)
  await connect(other.dataFolder)
  const [first, again, elsewhere] = workspace.connects.map((asked) => (asked as { machine: string }).machine)
  expect(again).toBe(first)
  expect(elsewhere).not.toBe(first)
})

test.each([
  ['the workspace no longer knows it', true, (workspace: FakeWorkspace) => workspace.revoke()],
  ['something in between refuses', false, (workspace: FakeWorkspace) => void (workspace.failWith = { status: 401, body: 'Sign in first' })],
])('leaving when %s counts as told: %s', async (_, told, meanwhile) => {
  const { workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  meanwhile(workspace)
  await expect(disconnectServer(dataFolder)).resolves.toBe(told)
})

test('leaving while the workspace is away still forgets the key', async () => {
  const { workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  await workspace.stop()
  await expect(disconnectServer(dataFolder)).resolves.toBe(false)
  expect(readConfig(dataFolder)).toMatchObject({ connection: null, folders })
})
