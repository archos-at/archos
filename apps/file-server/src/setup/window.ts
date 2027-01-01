import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, posix, win32 } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { system32 } from '../config/windows-system.ts'

type Environment = Record<string, string | undefined>

export function hasScreen(platform: NodeJS.Platform = process.platform, env: Environment = process.env): boolean {
  if (platform === 'win32' || platform === 'darwin') return !env.SSH_CONNECTION
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY)
}

type Opener = [string, ...string[]]

const opener = (): Opener =>
  process.platform === 'win32' ? [system32('rundll32.exe'), 'url.dll,FileProtocolHandler'] : [process.platform === 'darwin' ? 'open' : 'xdg-open']

/** In the person's own browser, where they are signed in. */
export function openAddress(address: string, [command, ...args]: Opener = opener()): void {
  const opening = spawn(command, [...args, address], { stdio: 'ignore', detached: true, windowsHide: true })
  opening.on('error', () => {})
  opening.unref()
}

const ON_WINDOWS = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe']
const ON_LINUX = ['microsoft-edge-stable', 'microsoft-edge', 'google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser']

export function windowBrowsers(platform: NodeJS.Platform = process.platform, env: Environment = process.env, exists: (path: string) => boolean = existsSync): string[] {
  const places =
    platform === 'win32'
      ? ON_WINDOWS.flatMap((browser) => [env['ProgramFiles(x86)'], env.ProgramFiles].flatMap((folder) => (folder ? [win32.join(folder, browser)] : [])))
      : platform === 'linux'
        ? ON_LINUX.flatMap((browser) => (env.PATH ?? '').split(delimiter).filter(Boolean).map((folder) => posix.join(folder, browser)))
        : []
  return places.filter(exists)
}

export const canShowPage = (): boolean => process.platform !== 'win32' || windowBrowsers().length > 0

/** Its own profile makes it a process of its own: it ends when the person closes the window, and the window goes when it is ended. */
export const windowArguments = (address: string, profile: string): string[] => [
  `--app=${address}`,
  `--user-data-dir=${profile}`,
  '--window-size=760,780',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-mode',
  '--disable-sync',
  '--disable-extensions',
  '--disable-features=Translate,msEdgeSidebarV2',
  '--do-not-de-elevate',
]

export interface SetupWindow {
  closed: Promise<void>
  close(): Promise<void>
}

const browserLeadsGroup = process.platform !== 'win32'
const KILLED_AFTER_MS = 10_000

function signalGroup(group: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-group, signal)
    return true
  } catch {
    return false
  }
}

async function untilGroupEnded(group: number): Promise<void> {
  for (let waited = 0; signalGroup(group, 0); waited += 50) {
    if (waited === KILLED_AFTER_MS) signalGroup(group, 'SIGKILL')
    await sleep(50)
  }
}

interface Shown {
  profile: string
  group?: number
}

/** A browser that ends before it asked for the page is broken or badly installed; the next one is tried. */
export function openWindow(address: string, { entered, browsers = windowBrowsers() }: { entered: () => boolean; browsers?: string[] }): SetupWindow {
  const shown: Shown[] = []
  let closing = false
  let kill = (): void => {}
  let ended = Promise.resolve()
  const show = (browser: string): Promise<void> => {
    const profile = mkdtempSync(join(tmpdir(), 'file-server-window-'))
    const showing = spawn(browser, windowArguments(address, profile), { stdio: 'ignore', detached: browserLeadsGroup })
    const group = browserLeadsGroup ? showing.pid : undefined
    shown.push({ profile, group })
    kill = () => void (group ? signalGroup(group, 'SIGTERM') : showing.kill())
    ended = new Promise((resolve) => showing.once('error', () => resolve()).once('exit', () => resolve()))
    return ended
  }
  const closed = (async () => {
    for (const browser of browsers) {
      await show(browser)
      if (closing || entered()) return
    }
    openAddress(address, process.platform === 'win32' && browsers[0] ? [browsers[0]] : undefined)
    await new Promise(() => {})
  })()
  return {
    closed,
    close: async () => {
      closing = true
      kill()
      await ended
      for (const { profile, group } of shown) {
        if (group) {
          signalGroup(group, 'SIGTERM')
          await untilGroupEnded(group)
        }
        rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      }
    },
  }
}
