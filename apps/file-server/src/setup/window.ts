import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, posix, win32 } from 'node:path'

type Environment = Record<string, string | undefined>

export function hasScreen(platform: NodeJS.Platform = process.platform, env: Environment = process.env): boolean {
  if (platform === 'win32' || platform === 'darwin') return !env.SSH_CONNECTION
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY)
}

const OPENERS: Partial<Record<NodeJS.Platform, [string, ...string[]]>> = {
  win32: ['rundll32', 'url.dll,FileProtocolHandler'],
  darwin: ['open'],
}

/** In the person's own browser, where they are signed in. */
export function openAddress(address: string): void {
  const [command, ...args] = OPENERS[process.platform] ?? ['xdg-open']
  const opening = spawn(command, [...args, address], { stdio: 'ignore', detached: true, windowsHide: true })
  opening.on('error', () => {})
  opening.unref()
}

const ON_WINDOWS = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe']
const ON_LINUX = ['microsoft-edge-stable', 'microsoft-edge', 'google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser']

export function windowBrowser(platform: NodeJS.Platform = process.platform, env: Environment = process.env, exists: (path: string) => boolean = existsSync): string | null {
  const places =
    platform === 'win32'
      ? ON_WINDOWS.flatMap((browser) => [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].flatMap((folder) => (folder ? [win32.join(folder, browser)] : [])))
      : platform === 'linux'
        ? ON_LINUX.flatMap((browser) => (env.PATH ?? '').split(delimiter).filter(Boolean).map((folder) => posix.join(folder, browser)))
        : []
  return places.find(exists) ?? null
}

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

export function openWindow(address: string, { entered, browser = windowBrowser() }: { entered: () => boolean; browser?: string | null }): SetupWindow {
  if (browser === null) {
    openAddress(address)
    return { closed: new Promise(() => {}), close: async () => {} }
  }
  const profile = mkdtempSync(join(tmpdir(), 'file-server-window-'))
  const showing = spawn(browser, windowArguments(address, profile), { stdio: 'ignore' })
  const ended = new Promise<void>((resolve) => showing.once('error', () => resolve()).once('exit', () => resolve()))
  const closed = ended.then(() => {
    if (entered()) return
    openAddress(address)
    return new Promise<void>(() => {})
  })
  return {
    closed,
    close: async () => {
      showing.kill()
      await ended
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    },
  }
}
