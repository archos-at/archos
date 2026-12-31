import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import { powershellCall } from './windows-system.ts'

export interface MappedDrive {
  /** `Z:` */
  letter: string
  /** `\\NAS\Projekte` */
  address: string
}

const DRIVES_KEY = 'HKCU:\\Network'
const PATIENCE_MS = 10_000

export const DRIVES_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$drives = @(if (Test-Path -LiteralPath $env:FS_DRIVES) {
  foreach ($key in Get-ChildItem -LiteralPath $env:FS_DRIVES) {
    $address = [string] $key.GetValue('RemotePath')
    if ($address) { @{ letter = $key.PSChildName.ToUpperInvariant() + ':'; address = $address } }
  }
})
ConvertTo-Json -Compress -InputObject $drives
`

/** The network drives this person has. Started as an administrator, a program does not see their letters: Windows keeps them for the desktop. */
export function mappedDrives(): MappedDrive[] {
  if (process.platform !== 'win32') return []
  const { command, args, env } = powershellCall(DRIVES_SCRIPT, { FS_DRIVES: DRIVES_KEY })
  try {
    return JSON.parse(execFileSync(command, args, { timeout: PATIENCE_MS, windowsHide: true, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'ignore'] })) as MappedDrive[]
  } catch {
    return []
  }
}

/** `Z:\2024` by the address of its share where the letter is not seen here; anything else as it was written. */
export function withoutUnseenLetter(path: string, drives: () => readonly MappedDrive[] = mappedDrives): string {
  const letter = /^([a-z]:)(?:$|[\\/])/i.exec(path)?.[1]?.toUpperCase()
  if (process.platform !== 'win32' || !letter || existsSync(`${letter}\\`)) return path
  const address = drives().find((drive) => drive.letter === letter)?.address
  return address ? win32.join(address, path.slice(2)) : path
}
