import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { asWindows } from '../../tests/windows.ts'
import { canShowPage, hasScreen, openWindow, windowArguments, windowBrowsers } from './window.ts'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const windows = { 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\Eva\\AppData\\Local' }
const there = (...paths: string[]) => (path: string) => paths.includes(path)

test('the browsers of the window: Edge before Chrome on Windows, those on the path on Linux, none on a Mac', () => {
  expect(windowBrowsers('win32', windows, there(CHROME, EDGE))).toEqual([EDGE, CHROME])
  expect(windowBrowsers('win32', windows, there(CHROME))).toEqual([CHROME])
  expect(windowBrowsers('win32', windows, (path) => path.startsWith(windows.LOCALAPPDATA)), 'one of this person alone is not there for the administrator').toEqual([])
  expect(windowBrowsers('win32', {}, there(EDGE))).toEqual([])
  expect(windowBrowsers('linux', { PATH: '/usr/local/bin:/usr/bin' }, there('/usr/bin/chromium', '/usr/bin/google-chrome'))).toEqual(['/usr/bin/google-chrome', '/usr/bin/chromium'])
  expect(windowBrowsers('linux', { PATH: '/usr/bin' }, there())).toEqual([])
  expect(windowBrowsers('darwin', { PATH: '/usr/bin' }, () => true)).toEqual([])
})

test('Windows without Edge and Chrome shows no page', () => {
  try {
    expect(canShowPage()).toBe(true)
    asWindows({ env: { 'ProgramFiles(x86)': '', ProgramFiles: '', LOCALAPPDATA: '' } })
    expect(canShowPage()).toBe(false)
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

test('a page can be seen where there is a screen', () => {
  expect(hasScreen('win32', {})).toBe(true)
  expect(hasScreen('win32', { SSH_CONNECTION: 'x' })).toBe(false)
  expect(hasScreen('linux', {})).toBe(false)
  expect(hasScreen('linux', { WAYLAND_DISPLAY: 'wayland-1' })).toBe(true)
})

test('the window is one page with a profile of its own', () => {
  expect(windowArguments('http://127.0.0.1:1/x', '/tmp/p')).toEqual(expect.arrayContaining(['--app=http://127.0.0.1:1/x', '--user-data-dir=/tmp/p']))
})

describe.skipIf(process.platform === 'win32')('while it is open', () => {
  const made: string[] = []
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true })
  })

  const program = (name: string, script: string): string => {
    const folder = mkdtempSync(join(tmpdir(), 'file-server-window-test-'))
    made.push(folder)
    const file = join(folder, name)
    writeFileSync(file, `#!/bin/sh\n${script}\n`)
    chmodSync(file, 0o755)
    return file
  }

  test('the person closing it ends the visit', async () => {
    await expect(openWindow('http://127.0.0.1:1/x', { browsers: [program('browser', 'exit 0')], entered: () => true }).closed).resolves.toBeUndefined()
  })

  test('ending the visit takes the window and its profile away', async () => {
    const browser = program('browser', 'for a in "$@"; do case $a in --user-data-dir=*) echo "${a#*=}" > "$0.profile";; esac; done; exec sleep 60')
    const window = openWindow('http://127.0.0.1:1/x', { browsers: [browser], entered: () => true })
    const profile = await vi.waitFor(() => readFileSync(`${browser}.profile`, 'utf8').trim())
    expect(existsSync(profile)).toBe(true)
    await window.close()
    await window.closed
    expect(existsSync(profile)).toBe(false)
  })

  test('a helper of the browser that still writes into the profile after the window closed is waited for, so the profile stays gone', async () => {
    const writesLater = `( trap '' TERM; echo > "$0.deaf"; sleep 0.5; mkdir -p "$profile/Default"; echo > "$profile/Default/Network Persistent State"; echo > "$0.written" ) &`
    const browser = program('browser', `for a in "$@"; do case $a in --user-data-dir=*) profile="\${a#*=}";; esac; done; echo "$profile" > "$0.profile"; ${writesLater} until [ -e "$0.deaf" ]; do sleep 0.01; done; exit 0`)
    const window = openWindow('http://127.0.0.1:1/x', { browsers: [browser], entered: () => true })
    await window.closed
    await window.close()
    await vi.waitFor(() => expect(existsSync(`${browser}.written`)).toBe(true))
    expect(existsSync(readFileSync(`${browser}.profile`, 'utf8').trim())).toBe(false)
  })

  test('a browser that ends at once leaves it to the next one, and both profiles go', async () => {
    const [broken, sound] = ['broken', 'sound'].map((name) => program(name, `for a in "$@"; do case $a in --user-data-dir=*) echo "\${a#*=}" > "$0.profile";; esac; done; ${name === 'sound' ? 'exec sleep 60' : 'exit 1'}`)) as [string, string]
    let entered = false
    const window = openWindow('http://127.0.0.1:1/x', { browsers: [broken, sound], entered: () => entered })
    const profiles = await vi.waitFor(() => {
      const read = [broken, sound].map((browser) => readFileSync(`${browser}.profile`, 'utf8').trim())
      expect(new Set(read.filter(existsSync)).size).toBe(2)
      return read
    })
    entered = true
    await window.close()
    await window.closed
    expect(profiles.filter(existsSync)).toEqual([])
  })

  test('taking it back before the page was asked for opens no other browser', async () => {
    const [first, second] = [program('first', 'echo > "$0.opened"; exec sleep 60'), program('second', 'echo > "$0.opened"')]
    const window = openWindow('http://127.0.0.1:1/x', { browsers: [first, second], entered: () => false })
    await vi.waitFor(() => expect(existsSync(`${first}.opened`)).toBe(true))
    await window.close()
    await window.closed
    expect(existsSync(`${second}.opened`)).toBe(false)
  })

  test('on Windows, where the default browser may not know the page at all, the same one is asked again', async () => {
    const browser = program('browser', 'echo "$1" >> "$0.opened"')
    asWindows()
    openWindow('http://127.0.0.1:1/x', { browsers: [browser], entered: () => false })
    await vi.waitFor(() => expect(readFileSync(`${browser}.opened`, 'utf8')).toBe('--app=http://127.0.0.1:1/x\nhttp://127.0.0.1:1/x\n'))
  })

  test('a browser that shows nothing leaves it to the default browser', async () => {
    const opener = program(process.platform === 'darwin' ? 'open' : 'xdg-open', 'echo "$1" > "$0.opened"')
    vi.stubEnv('PATH', `${join(opener, '..')}:${process.env.PATH}`)
    openWindow('http://127.0.0.1:1/x', { browsers: ['/no/such/browser'], entered: () => false })
    await vi.waitFor(() => expect(readFileSync(`${opener}.opened`, 'utf8').trim()).toBe('http://127.0.0.1:1/x'))
  })
})
