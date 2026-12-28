import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { FakeWorkspace, GOOD_CODE } from '../../tests/fake-workspace.ts'
import { configPath, readConfig, withFolder, withFolders, writeConfig } from '../config/config.ts'
import type { FileServer, ServerOptions } from '../server.ts'
import { connectServer, disconnectServer } from './connect.ts'
import { logPath } from './log.ts'
import { runService } from './service.ts'
import { isRunning, readStatus } from './status.ts'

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

const answering = ({ folders }: ServerOptions): FileServer => ({
  callTool: async (name, args) => ({ name, args, sees: folders.map(({ name }) => name) }),
  folders: async () => folders.map(({ name, saves }) => ({ name, saves, problem: null })),
  reading: () => ({ files: 3, read: 1, withoutText: 0, waiting: 2 }),
  serveStdio: async () => {},
  stop: async () => {},
})

function running(dataFolder: string) {
  const stop = new AbortController()
  const ended = runService({ dataFolder, startServer: answering, signal: stop.signal })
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
  expect(workspace.connects).toEqual([{ protocol: 1, code: GOOD_CODE, name: hostname().split('.')[0], platform: 'linux', version: expect.any(String), folders: [{ name: 'Projekte', saves: false }] }])
  await vi.waitFor(() => expect(readStatus(dataFolder)?.state).toBe('connected'), PATIENCE)
  await expect(workspace.ask('list', { folder: 'Projekte', path: 'Kündigung Huber' }).answer).resolves.toMatchObject({ outcome: 'completed', result: { sees: ['Projekte'] } })
  const status = readStatus(dataFolder)
  expect(isRunning(status)).toBe(true)
  expect(status).toMatchObject({ folders: [{ name: 'Projekte' }], reading: { files: 3 }, problem: null })
  await vi.waitFor(() => expect(readFileSync(logPath(dataFolder), 'utf8')).toContain('call.answered'), PATIENCE)
  const log = readFileSync(logPath(dataFolder), 'utf8')
  for (const secret of ['Huber', workspace.token, GOOD_CODE]) expect(log).not.toContain(secret)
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

test('leaving while the workspace is away still forgets the key', async () => {
  const { workspace, dataFolder, folders } = await office()
  await connectServer({ dataFolder, workspace: workspace.url, code: GOOD_CODE, folders })
  await workspace.stop()
  await expect(disconnectServer(dataFolder)).resolves.toBe(false)
  expect(readConfig(dataFolder)).toMatchObject({ connection: null, folders })
})
