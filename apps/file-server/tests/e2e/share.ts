/** Folders on a share that only an account of the office may open, as on a NAS: Windows, as administrator, `--account` with FILE_SERVER_TEST_PASSWORD. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { PLACES } from '../../src/install/places.ts'
import type { Outcome } from '../../src/link/wire.ts'
import { FakeWorkspace, GOOD_CODE } from '../fake-workspace.ts'
import { powershell, processesOf, traces, until } from './machine.ts'

const { values: options } = parseArgs({ options: { releases: { type: 'string' }, account: { type: 'string' } } })
const release = resolve(options.releases!, '1')
const program = join(release, readdirSync(release).find((name) => /^file-server-windows-.*\.exe$/.test(name))!)
const account = options.account!
const places = PLACES('machine')
const SHARE = 'Büro Pläne'
const base = 'C:\\file-server-share'
const words = 'Die Tür T04 wird als EI2 30-C ausgeführt.'
const inPowershell = (script: string): string => powershell(`$ErrorActionPreference = 'Stop'\n${script}`, { SHARE, BASE: base, ACCOUNT: account })

mkdirSync(join(base, '2024_017 Größenstraße'), { recursive: true })
writeFileSync(join(base, '2024_017 Größenstraße', 'Protokoll.txt'), words)
inPowershell(`icacls $env:BASE /inheritance:r /grant "$($env:ACCOUNT):(OI)(CI)R" '*S-1-5-32-544:(OI)(CI)F' | Out-Null
New-SmbShare -Name $env:SHARE -Path $env:BASE -ReadAccess $env:ACCOUNT | Out-Null
New-Item -Path HKCU:\\Network\\Y -Force | Out-Null
New-ItemProperty -Path HKCU:\\Network\\Y -Name RemotePath -Value "\\\\localhost\\$env:SHARE" -Force | Out-Null
net use "\\\\localhost\\$env:SHARE" $env:FILE_SERVER_TEST_PASSWORD "/user:$env:ACCOUNT" | Out-Null`)

const workspace = await new FakeWorkspace().start()

/** Not waited for in one piece: the workspace it talks to lives in this process. */
function run(args: readonly string[], env: Record<string, string> = {}): Promise<string> {
  const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } })
  let said = ''
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (part: string) => (said += part))
  return new Promise((done, failed) => child.once('error', failed).once('close', (code) => (code === 0 ? done(said) : failed(new Error(`${args[0]} ended with ${code}: ${said}`)))))
}

const ask = (): Promise<Outcome> => workspace.ask('grep', { folder: `${SHARE}/2024_017 Größenstraße`, pattern: 'Tür T04' }, { seconds: 30 }).answer
const answers = async (): Promise<boolean> => {
  const outcome = await ask()
  return outcome.outcome === 'completed' && (outcome.result as { files: unknown[] }).files.length === 1
}
const isAway = async (): Promise<boolean> => {
  const outcome = await ask()
  return outcome.outcome === 'failed' && outcome.error.code === 'unreachable'
}

try {
  await run(['connect', '--code', GOOD_CODE, '--folder', 'Y:\\', '--workspace', workspace.url], { FILE_SERVER_INSTALLS_NEXT: 'yes' })
  const { folders } = JSON.parse(readFileSync(join(places.dataFolder, 'config.json'), 'utf8')) as { folders: { name: string; path: string }[] }
  assert.deepEqual(folders.map(({ name, path }) => [name, path.replace(/\\$/, '')]), [[SHARE, `\\\\localhost\\${SHARE}`]])
  console.log('ok  a drive letter only the desktop knows is taken by the address of its share')

  const said = await run(['install'])
  assert(said.includes('-Account'), said)
  await until('the share to stay closed to the system', 30, isAway)
  console.log('ok  who installs it is told that the system may not open the share')

  const withAccount = await run(['install', '--account', account], { FILE_SERVER_PASSWORD: process.env.FILE_SERVER_TEST_PASSWORD! })
  assert(!withAccount.includes('-Account'), withAccount)
  await until('answers from the share', 60, answers)
  console.log('ok  an account given to the installed program opens it')

  inPowershell('Stop-Service LanmanServer -Force')
  await until('the share to be away', 60, isAway)
  inPowershell('Start-Service LanmanServer')
  console.log(`ok  a share that was away answers again by itself  (${(await until('answers again', 120, answers)).seconds.toFixed(1)} s)`)
} catch (error) {
  for (const file of ['service.log', 'file-server.log']) {
    const path = join(places.dataFolder, 'log', file)
    if (existsSync(path)) console.error(`--- ${file}\n${readFileSync(path, 'utf8').slice(-6_000)}`)
  }
  throw error
} finally {
  if (existsSync(places.program)) await run(['uninstall', '--yes'])
  await until('nothing to be left', 60, () => traces(places, 'machine').length === 0 && processesOf(places).length === 0)
  inPowershell(`Start-Service LanmanServer
Remove-SmbShare -Name $env:SHARE -Force
Remove-Item HKCU:\\Network\\Y -Recurse`)
  await workspace.stop()
  rmSync(base, { recursive: true, force: true })
}
