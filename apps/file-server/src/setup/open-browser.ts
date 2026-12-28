import { spawn } from 'node:child_process'

type Environment = Record<string, string | undefined>

/** Whether somebody sits in front of this computer who could see a page. */
export function hasScreen(platform: NodeJS.Platform = process.platform, env: Environment = process.env): boolean {
  if (platform === 'win32') return !env.SSH_CONNECTION
  if (platform === 'darwin') return !env.SSH_CONNECTION
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY)
}

const OPENERS: Partial<Record<NodeJS.Platform, [string, ...string[]]>> = {
  win32: ['rundll32', 'url.dll,FileProtocolHandler'],
  darwin: ['open'],
}

export function openBrowser(address: string): void {
  const [command, ...args] = OPENERS[process.platform] ?? ['xdg-open']
  const opening = spawn(command, [...args, address], { stdio: 'ignore', detached: true, windowsHide: true })
  opening.on('error', () => {})
  opening.unref()
}
