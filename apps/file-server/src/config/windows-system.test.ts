import { type ChildProcess, execFile, execFileSync, spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { asWindows } from '../../tests/windows.ts'
import { elevated, isClosedOnWindows, showVersionInApps } from '../install/windows.ts'
import { proxyFor } from '../link/system-proxy.ts'
import { sharedHere } from '../setup/disks.ts'
import { openAddress } from '../setup/window.ts'
import { privateFolder } from './private-file.ts'
import { mappedDrives } from './mapped-drives.ts'
import { powershellCall } from './windows-system.ts'

vi.mock('node:child_process', () => {
  const child = () => {
    const started = Object.assign(new EventEmitter(), { unref: () => {} })
    setImmediate(() => started.emit('exit', 0))
    return started as unknown as ChildProcess
  }
  const answers = (_command: string, _args: string[], _options: object, done: (error: null, answer: { stdout: string; stderr: string }) => void) => done(null, { stdout: '', stderr: '' })
  return { execFile: vi.fn(answers), execFileSync: vi.fn(), spawn: vi.fn(child) }
})

const started = () => [vi.mocked(execFile).mock.calls, vi.mocked(execFileSync).mock.calls, vi.mocked(spawn).mock.calls].flat() as [string, string[]][]

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'windows-'))
  asWindows({ env: { SystemRoot: 'D:\\Windows', PATH: 'C:\\Users\\Eva\\Downloads', HTTPS_PROXY: undefined, https_proxy: undefined, ALL_PROXY: undefined, all_proxy: undefined } })
  vi.clearAllMocks()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

describe('what this program starts on Windows', () => {
  test.each<[string, () => unknown]>([
    ['closing a folder', () => privateFolder(join(root, 'data'))],
    ['looking for shares', () => sharedHere()],
    ['looking for network drives', () => mappedDrives()],
    ['looking for the proxy', () => proxyFor('https://app.example.com')],
    ['opening an address', () => openAddress('https://app.example.com')],
    ['showing the version', () => showVersionInApps('1.2.3')],
    ['asking whose a folder is', () => isClosedOnWindows(root)],
    ['asking for more rights', () => elevated(['setup'])],
  ])('comes from Windows itself, not from the folder it was started in: %s', async (_, work) => {
    await work()
    expect(started().length).toBeGreaterThan(0)
    for (const [command] of started()) expect(command).toMatch(/^D:\\Windows\\System32\\/)
  })

  test('never has an address in a script', async () => {
    await proxyFor("https://a';calc;'.com")
    const calls = started()
    expect(calls.some(([command]) => command.endsWith('powershell.exe'))).toBe(true)
    expect(JSON.stringify(calls.map(([, args]) => args))).not.toContain('calc')
  })
})

test('a script finds its values in the environment, and nothing of a PowerShell above it', () => {
  const { env, args } = powershellCall('$env:FS_NAME', { FS_NAME: 'Büro' }, { PSModulePath: 'x', Path: 'y' })
  expect(env).toEqual({ Path: 'y', FS_NAME: 'Büro' })
  expect(args.at(-1)).toMatch(/\$env:FS_NAME$/)
})
