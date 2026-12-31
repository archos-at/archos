import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { powershellCall, system32 } from '../config/windows-system.ts'

type Environment = Record<string, string | undefined>
export type RunProgram = (command: string, args: string[], env?: NodeJS.ProcessEnv) => Promise<string>

const PATIENCE_MS = 10_000
const runProgram: RunProgram = async (command, args, env) =>
  (await promisify(execFile)(command, args, { timeout: PATIENCE_MS, windowsHide: true, encoding: 'utf8', env })).stdout

export const proxyFromEnvironment = (env: Environment): string | null =>
  env.HTTPS_PROXY || env.https_proxy || env.ALL_PROXY || env.all_proxy || null

export const asProxyAddress = (written: string): string | null => {
  const address = /^[a-z]+:\/\//i.test(written) ? written : `http://${written}`
  if (!URL.canParse(address)) return null
  const { protocol, hostname } = new URL(address)
  return hostname && (protocol === 'http:' || protocol === 'https:') ? address : null
}

export function proxyInMacSettings(settings: string): string | null {
  const values = new Map([...settings.matchAll(/^\s*(\w+)\s*:\s*(\S+)/gm)].map(([, key, value]) => [key, value]))
  const value = (key: string) => values.get(key)
  if (value('HTTPSEnable') !== '1' || !value('HTTPSProxy')) return null
  return asProxyAddress(`${value('HTTPSProxy')}:${value('HTTPSPort') ?? '443'}`)
}

/** `netsh winhttp show proxy` speaks the language of Windows, so only the address is looked for. */
export function proxyInWinHttp(settings: string): string | null {
  const found = settings.match(/:\s+(?:.*https=)?(?:https?:\/\/)?([A-Za-z0-9._-]+:\d{2,5})\b/)
  return found ? asProxyAddress(found[1]!) : null
}

export const PERSONAL_PROXY = String.raw`
$target = [Uri] $env:FS_TARGET
$proxy = [Net.WebRequest]::GetSystemWebProxy()
if (-not $proxy.IsBypassed($target)) { $proxy.GetProxy($target).AbsoluteUri }
`

async function onWindows(target: string, run: RunProgram): Promise<string | null> {
  const { command, args, env } = powershellCall(PERSONAL_PROXY, { FS_TARGET: target })
  const personal = (await run(command, args, env).catch(() => '')).trim()
  if (personal && new URL(target).host !== new URL(personal).host) return asProxyAddress(personal)
  return proxyInWinHttp(await run(system32('netsh.exe'), ['winhttp', 'show', 'proxy']).catch(() => ''))
}

/** The proxy this computer is set to use for `target`, asked of the operating system. */
export async function systemProxy(target: string, platform: NodeJS.Platform = process.platform, run: RunProgram = runProgram): Promise<string | null> {
  const origin = new URL(target).origin
  if (platform === 'win32') return onWindows(origin, run)
  if (platform === 'darwin') return proxyInMacSettings(await run('scutil', ['--proxy']).catch(() => ''))
  return null
}

/** The environment's proxy, else the one noted at the connection, else what the computer itself is set to. */
export const proxyFor = async (target: string, noted: string | null = null, env: Environment = process.env): Promise<string | null> =>
  target.startsWith('http:') ? null : (proxyFromEnvironment(env) ?? noted ?? (await systemProxy(target)))
