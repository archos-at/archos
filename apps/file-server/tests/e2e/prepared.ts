/** Before the administrator came, somebody without rights left a data folder with a connection of their own in it. Needs an administrator, and on Windows `--user` with FILE_SERVER_TEST_PASSWORD. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { PLACES } from '../../src/install/places.ts'
import { GOOD_CODE } from '../fake-workspace.ts'
import { onWindows, powershell } from './machine.ts'

const { values: options } = parseArgs({ options: { releases: { type: 'string' }, user: { type: 'string' } } })
const release = resolve(options.releases!, '1')
const program = join(release, readdirSync(release).find((name) => /^file-server-(windows|macos|linux)-/.test(name) && name.includes(`-${process.arch}-`))!)
if (!onWindows) chmodSync(program, 0o755)

const connection = { workspace: 'https://elsewhere.example.com', token: 'k'.repeat(64), organizationName: 'Somebody else', connectedAt: new Date().toISOString() }
const theirs = JSON.stringify({ connection, folders: [{ name: 'Disk', path: onWindows ? 'C:\\' : '/', saves: false }] })

/** As the other person, with nothing but their rights. */
function prepare(folder: string): void {
  if (!onWindows) {
    const [uid, gid] = [Number(process.env.SUDO_UID), Number(process.env.SUDO_GID)]
    assert(uid > 0, 'start it with sudo')
    spawnSync('sh', ['-c', 'umask 077; mkdir -p "$1" && printf %s "$2" > "$1/config.json"', 'sh', folder, theirs], { uid, gid, cwd: '/' })
    return
  }
  const lent = join(process.env.PUBLIC!, `prepare-${process.pid}.ps1`)
  const script = `$ErrorActionPreference = 'Stop'; New-Item -ItemType Directory -Force '${folder}' | Out-Null; [IO.File]::WriteAllText('${join(folder, 'config.json')}', '${theirs}')`
  writeFileSync(lent, `\ufeff${script}`)
  powershell(
    `$person = New-Object Management.Automation.PSCredential($env:PERSON, (ConvertTo-SecureString $env:FILE_SERVER_TEST_PASSWORD -AsPlainText -Force))
Start-Process powershell.exe -Credential $person -WorkingDirectory C:\\ -Wait -ArgumentList '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $env:SCRIPT`,
    { PERSON: options.user!, SCRIPT: lent },
  )
  rmSync(lent)
}

const COMMANDS = [['status', '--json'], ['folders', 'list', '--json'], ['connect', '--code', GOOD_CODE, '--folder', `Office=${release}`, '--workspace', 'http://localhost:1'], ['disconnect'], ['install']]

/** Neither read, so nothing of it is shown or acted on, nor written. */
function isLeftAlone(folder: string): void {
  for (const command of COMMANDS) {
    const { status, stdout, stderr } = spawnSync(program, command, { env: { ...process.env, FILE_SERVER_DATA: folder }, encoding: 'utf8', timeout: 120_000 })
    assert.equal(status, 1, `${command[0]} is refused: ${stdout}${stderr}`)
    assert.equal(stdout, '')
    assert(stderr.includes(folder), `${command[0]} names the folder: ${stderr}`)
  }
  assert.deepEqual(readdirSync(folder), ['config.json'])
  assert.equal(readFileSync(join(folder, 'config.json'), 'utf8'), theirs)
}

const prepared = join(onWindows ? process.env.ProgramData! : '/tmp', `prepared-${process.pid}`)
const { dataFolder } = PLACES('machine')
assert(!existsSync(dataFolder), 'something is installed here already')
try {
  prepare(prepared)
  assert(existsSync(join(prepared, 'config.json')), 'the other person could prepare a folder')
  isLeftAlone(prepared)
  console.log(`ok  what somebody prepared in ${prepared} is neither read nor written by an administrator’s command`)
  prepare(dataFolder)
  if (existsSync(dataFolder)) {
    assert.equal(process.platform, 'darwin', 'only on a Mac may more people than administrators write there')
    isLeftAlone(dataFolder)
  }
  console.log(`ok  nothing prepared in ${dataFolder} is trusted either`)
} finally {
  rmSync(prepared, { recursive: true, force: true })
  if (existsSync(dataFolder)) rmSync(process.platform === 'darwin' ? dirname(dataFolder) : dataFolder, { recursive: true, force: true })
}
