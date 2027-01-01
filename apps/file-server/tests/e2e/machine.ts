import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { dirname, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Places, Scope } from '../../src/install/places.ts'

export const onWindows = process.platform === 'win32'

export async function until<Found>(what: string, seconds: number, look: () => Found | Promise<Found>): Promise<{ found: NonNullable<Found>; seconds: number }> {
  const began = Date.now()
  for (;;) {
    const found = await look()
    if (found) return { found: found as NonNullable<Found>, seconds: (Date.now() - began) / 1000 }
    if (Date.now() - began > seconds * 1000) throw new Error(`Waited ${seconds} s in vain: ${what}`)
    await sleep(250)
  }
}

export interface RunningProcess {
  pid: number
  parent: number
  command: string
}

export const powershell = (script: string, env: Record<string, string> = {}): string =>
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    encoding: 'utf8',
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'psmodulepath')), ...env },
  }).trim()

/** Every process of the installed program, whatever it is doing. */
export function processesOf({ program, dataFolder }: Places): RunningProcess[] {
  const folders = [dirname(program) + sep, dataFolder + sep]
  const own = (path: string) => folders.some((folder) => path.startsWith(folder))
  if (onWindows) {
    const said = powershell('ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Where-Object ExecutablePath | Select-Object ProcessId, ParentProcessId, ExecutablePath, CommandLine)')
    const all = JSON.parse(said) as { ProcessId: number; ParentProcessId: number; ExecutablePath: string; CommandLine: string | null }[]
    return all.filter(({ ExecutablePath }) => own(ExecutablePath)).map((one) => ({ pid: one.ProcessId, parent: one.ParentProcessId, command: one.CommandLine ?? '' }))
  }
  if (process.platform === 'darwin') {
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' }).split('\n')
    return rows.map((row) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(row)).flatMap((found) => (found && own(found[3]!) ? [{ pid: Number(found[1]), parent: Number(found[2]), command: found[3]! }] : []))
  }
  return readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
    try {
      if (!own(readlinkSync(`/proc/${pid}/exe`))) return []
      const parent = Number(/^PPid:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1])
      return [{ pid: Number(pid), parent, command: readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ').trim() }]
    } catch {
      return []
    }
  })
}

export function kill(pid: number): void {
  if (onWindows) execFileSync('taskkill.exe', ['/F', '/PID', String(pid)], { stdio: 'ignore' })
  else process.kill(pid, 'SIGKILL')
}

/** What the installation left on this machine. */
export function traces(places: Places, scope: Scope): string[] {
  const files = [dirname(places.program), places.dataFolder, ...(onWindows ? [] : [places.service]), ...(places.shortcut ? [places.shortcut] : [])].filter(existsSync)
  if (onWindows) {
    const left = powershell(
      `if (Get-ScheduledTask -TaskName $env:TITLE -ErrorAction SilentlyContinue) { 'task' }
if (Test-Path ('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\' + $env:TITLE)) { 'entry in Apps' }
if (Test-Path (Join-Path ([Environment]::GetFolderPath('CommonPrograms')) ($env:TITLE + '.lnk'))) { 'shortcut' }`,
      { TITLE: places.service },
    )
    return [...files, ...left.split(/\r?\n/).filter(Boolean)]
  }
  if (process.platform === 'linux') {
    const said = execFileSync('systemctl', [...(scope === 'person' ? ['--user'] : []), 'list-units', '--all', '--no-legend', 'file-server.service'], { encoding: 'utf8' }).trim()
    const user = scope === 'machine' && /^file-server:/m.test(readFileSync('/etc/passwd', 'utf8')) ? ['user file-server'] : []
    return [...files, ...(said ? [said] : []), ...user]
  }
  return files
}
