import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { asWindows } from '../../tests/windows.ts'
import { writeConfig } from '../config/config.ts'
import { Problem } from '../config/problem.ts'
import { asAdministrator, installService, setupForEverybody, startAnew, trustedDataFolder } from '../install/index.ts'
import { openSetup } from '../setup/server.ts'
import { canShowPage, openAddress, openWindow } from '../setup/window.ts'
import { connect } from './connect.ts'
import { doubleClicked, setup } from './setup.ts'
import { EXIT } from './shell.ts'

vi.mock('../install/index.ts')
vi.mock('../setup/server.ts')
vi.mock('../setup/window.ts')
vi.mock('./connect.ts', async (original) => ({ ...(await original<typeof import('./connect.ts')>()), connect: vi.fn() }))

const keyboard = () => Object.assign(new PassThrough(), { isTTY: true, setRawMode: vi.fn().mockReturnThis() })
let keys: ReturnType<typeof keyboard>
let said: string
let dataFolder: string

beforeEach(() => {
  dataFolder = mkdtempSync(join(tmpdir(), 'setup-'))
  keys = keyboard()
  said = ''
  for (const stream of [process.stdout, process.stderr]) vi.spyOn(stream, 'write').mockImplementation((text) => Boolean((said += String(text))))
  asWindows({ stdin: keys })
  vi.mocked(asAdministrator).mockResolvedValue(null)
  vi.mocked(setupForEverybody).mockResolvedValue(null)
  vi.mocked(startAnew).mockResolvedValue(EXIT.fine)
  vi.mocked(trustedDataFolder).mockResolvedValue(dataFolder)
  vi.mocked(canShowPage).mockReturnValue(true)
  vi.mocked(connect).mockResolvedValue(EXIT.fine)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetAllMocks()
  rmSync(dataFolder, { recursive: true, force: true })
})

async function afterKey(work: Promise<number>): Promise<number> {
  const ended = vi.fn()
  void work.then(ended)
  await vi.waitFor(() => expect(keys.setRawMode).toHaveBeenCalledWith(true))
  await new Promise(setImmediate)
  expect(ended).not.toHaveBeenCalled()
  keys.write('x')
  return work
}

describe('a double click on Windows', () => {
  test('says what is coming before Windows asks, and leaves no console behind', async () => {
    vi.mocked(startAnew).mockImplementation(async () => {
      expect(said).not.toBe('')
      return EXIT.fine
    })
    await expect(doubleClicked([])).resolves.toBe(EXIT.fine)
    expect(startAnew).toHaveBeenCalledWith(['setup'], 'Hidden')
    expect(keys.setRawMode).not.toHaveBeenCalled()
  })

  test.each([
    ['nobody agreed', () => Promise.reject(new Problem('not_allowed')), /„Ja“|“Yes”/],
    ['it could not start', () => Promise.resolve(5), /start 5/],
  ])('keeps its words on the screen until a key is pressed when %s', async (_, fails, words) => {
    vi.mocked(startAnew).mockImplementation(fails)
    await expect(afterKey(doubleClicked([]))).resolves.toBe(EXIT.failed)
    expect(said).toMatch(words)
  })

  test('opens a console to answer in where no browser can show the page', async () => {
    vi.mocked(canShowPage).mockReturnValue(false)
    await doubleClicked([])
    expect(startAnew).toHaveBeenCalledWith(['setup'], 'Normal')
  })
})

describe('a double click on a Mac', () => {
  beforeEach(() => {
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'darwin' } }))
    vi.mocked(openSetup).mockResolvedValue({ address: 'http://127.0.0.1:1/own', entered: () => true, finished: Promise.resolve(), close: async () => {} })
    vi.mocked(openWindow).mockReturnValue({ closed: new Promise(() => {}), close: async () => {} })
  })

  test('opens the page of the setup that was started as administrator, and ends', async () => {
    vi.mocked(setupForEverybody).mockResolvedValue('http://127.0.0.1:1/administrator')
    await expect(doubleClicked([])).resolves.toBe(EXIT.fine)
    expect(openAddress).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:1/administrator')
    expect(openSetup).not.toHaveBeenCalled()
  })

  test('goes on for the person when they refused, and names the exact line where only an administrator may', async () => {
    await doubleClicked([])
    expect(openSetup).toHaveBeenLastCalledWith(expect.objectContaining({ dataFolder, problem: undefined }))
    vi.mocked(trustedDataFolder).mockRejectedValue(new Problem('closed', { path: '/Library' }))
    await doubleClicked([])
    expect(openSetup).toHaveBeenLastCalledWith(expect.objectContaining({ problem: expect.objectContaining({ kind: 'closed', details: { command: 'sudo file-server setup' } }) }))
  })
})

describe('without a browser that can show the page', () => {
  beforeEach(() => {
    vi.mocked(canShowPage).mockReturnValue(false)
  })

  test('the questions are asked in the console, nothing is opened, and the window stays until it was read', async () => {
    await expect(afterKey(setup(['--elevated', '--code', 'A', '--workspace', 'https://x.example']))).resolves.toBe(EXIT.fine)
    expect(said).toContain('Edge')
    expect(connect).toHaveBeenCalledWith(['--code', 'A', '--workspace', 'https://x.example'])
    expect(installService).toHaveBeenCalledOnce()
    for (const opens of [openSetup, openWindow]) expect(opens).not.toHaveBeenCalled()
  })

  test('a connected server is not connected again, and somebody’s own console is not held up', async () => {
    writeConfig(dataFolder, { connection: { workspace: 'https://x', token: 't', organizationName: null, connectedAt: 'now' }, folders: [], hidden: [], proxy: null })
    await setup([])
    for (const changes of [connect, installService, keys.setRawMode]) expect(changes).not.toHaveBeenCalled()
  })
})
