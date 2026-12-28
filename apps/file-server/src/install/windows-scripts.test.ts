import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { powershellCall } from '../config/windows-system.ts'
import { PERSONAL_PROXY } from '../link/system-proxy.ts'
import { SHARES_SCRIPT } from '../setup/disks.ts'
import { WINDOWS_SCRIPTS } from './windows-scripts.ts'

const POWERSHELL = process.platform === 'win32' ? 'powershell.exe' : 'pwsh'

function ran(script: string, values: Record<string, string> = {}): string {
  const { args, env } = powershellCall(script, values)
  return execFileSync(POWERSHELL, args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

const hasPowershell = (() => {
  try {
    return ran("'yes'") === 'yes'
  } catch {
    return false
  }
})()

const PARSE = String.raw`
$errors = $null
[void] [Management.Automation.Language.Parser]::ParseInput($env:FS_SCRIPT, [ref] $null, [ref] $errors)
$errors | ForEach-Object { $_.Message }
`
const REGISTRY = String.raw`
function Get-Item([string] $LiteralPath) {
  $values = [ordered] @{ Projekte = 'CSCFlags=0', 'Path=D:\0815 Haus', 'Type=0'; 'Büro Pläne' = 'Path=E:\Größen 1:50', 'Remark='; 'IPC$' = @('Remark=') }
  if (-not $env:FS_SOME) { $values.Clear() }
  $key = [pscustomobject] @{ Values = $values }
  $key | Add-Member ScriptMethod GetValueNames { $this.Values.Keys }
  $key | Add-Member ScriptMethod GetValue { param($name) $this.Values[$name] } -PassThru
}
`

const TASKS = String.raw`
function Note([string] $what) { Add-Content -LiteralPath $env:FS_NOTED $what }
function Get-ScheduledTask { [pscustomobject] @{ Principal = [pscustomobject] @{ LogonType = 'ServiceAccount'; UserId = 'S-1-5-18' } } }
function Disable-ScheduledTask { process { Note 'disabled' } }
function Enable-ScheduledTask { process { Note 'enabled' } }
function Stop-ScheduledTask { process { Note 'stopped' } }
function Start-ScheduledTask { process { Note 'started' } }
function Get-CimInstance { }
`

describe.runIf(hasPowershell)('the scripts for Windows', () => {
  test.each(Object.entries({ ...WINDOWS_SCRIPTS, shares: SHARES_SCRIPT, proxy: PERSONAL_PROXY }))('PowerShell understands %s', (_, script) => {
    expect(ran(PARSE, { FS_SCRIPT: script })).toBe('')
  })

  test('shares keep their umlauts and their digits, and none are an empty list', () => {
    expect(JSON.parse(ran(REGISTRY + SHARES_SCRIPT, { FS_SHARES: 'x', FS_SOME: 'yes' }))).toEqual([
      { name: 'Projekte', path: 'D:\\0815 Haus' },
      { name: 'Büro Pläne', path: 'E:\\Größen 1:50' },
    ])
    expect(JSON.parse(ran(REGISTRY + SHARES_SCRIPT, { FS_SHARES: 'x' }))).toEqual([])
  })

  test('a program that was running runs on when its new account is refused', () => {
    const folder = mkdtempSync(join(tmpdir(), 'file-server-task-'))
    try {
      const values = { FS_TITLE: 'X', FS_PROGRAM: join(folder, 'program'), FS_DATA: join(folder, 'data'), FS_ACCOUNT: 'NAS\\nobody', FS_PASSWORD: 'x', FS_NOTED: join(folder, 'noted') }
      const here = (script: string) => TASKS + script.replace("[Environment]::GetFolderPath('CommonPrograms')", '$env:FS_DATA')
      ran(here(WINDOWS_SCRIPTS.stop), values)
      expect(() => ran(here(WINDOWS_SCRIPTS.install), values)).toThrow(/account/)
      ran(here(WINDOWS_SCRIPTS.resume), values)
      expect(readFileSync(values.FS_NOTED, 'utf8').trim().split(/\r?\n/)).toEqual(['disabled', 'stopped', 'enabled', 'started'])
    } finally {
      rmSync(folder, { recursive: true })
    }
  })

  test('an address with a quote in it stays an address', () => {
    const said = ran(PERSONAL_PROXY, { FS_TARGET: "https://a';'broke-out';'.com" })
    expect(said).not.toMatch(/^broke-out$/m)
  })
})
