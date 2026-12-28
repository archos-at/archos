/** Installs a real build the way an office does, holds it to what it promises, and removes it again. `--releases` is what build/test-releases.mjs wrote. */
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { PLACES, type Scope, scopeHere } from '../../src/install/places.ts'
import { FakeWorkspace, GOOD_CODE } from '../fake-workspace.ts'
import { kill, onWindows, powershell, processesOf, traces, until } from './machine.ts'

const PORT = 18_999
const MOST_PROCESSES = 12
const { values: options } = parseArgs({ options: { releases: { type: 'string' }, account: { type: 'string' } } })
const releases = resolve(options.releases!)
const scope: Scope = scopeHere()
const places = PLACES(scope)
const times: Record<string, string> = {}
const note = (what: string, seconds?: number): void => {
  if (seconds !== undefined) times[what] = `${seconds.toFixed(1)} s`
  console.log(`ok  ${what}${seconds === undefined ? '' : `  (${seconds.toFixed(1)} s)`}`)
}

const releaseOf = (number: string) => {
  const envelope = JSON.parse(readFileSync(join(releases, number, 'release.json'), 'utf8')) as { payload: string; signature: string }
  const payload = Buffer.from(envelope.payload, 'base64')
  const { version, artifacts } = JSON.parse(payload.toString('utf8')) as { version: string; artifacts: { kind: string; system: string; arch?: string; file: string }[] }
  const offer = { version, url: `http://localhost:${PORT}/${number}/release.json`, sha256: createHash('sha256').update(payload).digest('hex'), signature: envelope.signature }
  return { version, offer, program: artifacts.find(({ kind, arch }) => kind === 'program' && arch === process.arch)!.file, script: artifacts.find(({ kind, system }) => kind === 'script' && system === (onWindows ? 'windows' : 'linux'))!.file }
}
const [first, second, broken] = ['1', '2', '3'].map(releaseOf) as [ReturnType<typeof releaseOf>, ReturnType<typeof releaseOf>, ReturnType<typeof releaseOf>]

const downloads = http.createServer((request, response) => {
  const asked = new URL(request.url!, 'http://localhost')
  const whereItLies = `${asked.pathname}?redirected`
  if (!asked.search) return void response.writeHead(302, { location: whereItLies }).end()
  const path = join(releases, decodeURIComponent(asked.pathname))
  if (!path.startsWith(releases) || !existsSync(path)) return void response.writeHead(404).end()
  response.writeHead(200, { 'content-length': statSync(path).size })
  createReadStream(path).pipe(response)
})

const base = mkdtempSync(join(onWindows ? 'C:\\' : tmpdir(), 'Büro Ablage '))
const office = join(base, 'Projekte')
const longPath = Array.from({ length: 9 }, (_, index) => `${index + 1}_Ausführungsplanung Geländer und Stiegenhäuser`)
const minutes = Buffer.from('Protokoll der 14. Baubesprechung\nDie Tür T04 wird als EI2 30-C ausgeführt.\n')
mkdirSync(join(office, '2024_017 Größenstraße', ...longPath), { recursive: true })
writeFileSync(join(office, '2024_017 Größenstraße', 'Protokoll Übergabe.txt'), minutes)
writeFileSync(join(office, '2024_017 Größenstraße', ...longPath, 'Türliste Obergeschoß.txt'), minutes)
assert(join(office, ...longPath).length > 260)
if (scope === 'machine' && !onWindows) execFileSync('chmod', ['-R', 'go-rwx', office])

const workspace = await new FakeWorkspace().start()
await new Promise<void>((done) => downloads.listen(PORT, 'localhost', done))

async function runInstaller({ script }: { script: string }, number: string, args: readonly string[]): Promise<void> {
  const path = join(releases, number, script)
  const [command, before] = onWindows ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass']] : ['sh', []]
  const password = process.env.FILE_SERVER_TEST_PASSWORD
  const given = password
    ? ['-Command', `& '${path}' @args -Password (ConvertTo-SecureString $env:FILE_SERVER_TEST_PASSWORD -AsPlainText -Force)`.replace('@args', args.map((one) => (one.startsWith('-') ? one : `'${one}'`)).join(' '))]
    : [...(onWindows ? ['-File'] : []), path, ...args]
  await run(command as string, [...before, ...given])
}

async function run(command: string, args: readonly string[]): Promise<void> {
  const child = spawn(command, args, { stdio: 'inherit' })
  await new Promise<void>((done, failed) => {
    child.once('error', failed)
    child.once('exit', (code) => (code === 0 ? done() : failed(new Error(`${command} ended with ${code}`))))
  })
}

async function answered(name: string, args: Record<string, unknown>): Promise<{ id: string; result: Record<string, unknown> }> {
  const { id, answer } = workspace.ask(name, args, { seconds: 60 })
  const outcome = await answer
  assert.equal(outcome.outcome, 'completed', JSON.stringify(outcome))
  return { id, result: (outcome as { result: Record<string, unknown> }).result }
}

const versionNow = () => workspace.syncs.at(-1)?.version
const program = () => supervised()[0]
const supervised = () => {
  const all = processesOf(places)
  const supervisors = all.filter(({ command }) => command.includes('supervise')).map(({ pid }) => pid)
  return all.filter(({ command, parent }) => /\srun"?$/.test(command.trim()) && supervisors.includes(parent))
}
const fresh = async (what: string, seconds: number) => {
  const before = workspace.syncs.length
  return (await until(what, seconds, () => workspace.syncs.length > before)).seconds
}

async function answersEverything(): Promise<void> {
  const folder = 'Projekte/2024_017 Größenstraße'
  const listed = (await answered('list', { folder, depth: 20, name_contains: 'türliste' })).result as { entries: { path: string }[] }
  assert.deepEqual(listed.entries.map(({ path }) => path), [[...longPath, 'Türliste Obergeschoß.txt'].join('/')])
  const found = (await answered('grep', { folder, pattern: 'Tür T04', output_mode: 'content' })).result as { files: { path: string }[] }
  assert.deepEqual(found.files.map(({ path }) => path).sort(), [[...longPath, 'Türliste Obergeschoß.txt'].join('/'), 'Protokoll Übergabe.txt'].sort())
  const { id } = await answered('send', { folder, path: 'Protokoll Übergabe.txt', max_bytes: 1_000_000 })
  assert.deepEqual(workspace.received.get(id), minutes)
}

/** Looked at the whole time: nothing in here may ever start more and more of itself. */
let most = 0
const watching = setInterval(() => {
  const now = processesOf(places)
  most = Math.max(most, now.length)
  if (now.length <= MOST_PROCESSES) return
  for (const { pid } of now) kill(pid)
  console.error(`${now.length} processes of the program at once`)
  process.exit(1)
}, onWindows ? 5_000 : 500)

/** A helper that took itself for the program would start another one, and that one the next. */
function checkHelpers(): void {
  const program = join(releases, '1', first.program)
  chmodSync(program, 0o755)
  for (const role of ['', 'nonsense', 'look']) {
    for (const args of [[], ['run'], ['supervise'], ['setup']]) {
      const { status } = spawnSync(program, args, { env: { ...process.env, FILE_SERVER_HELPER: role }, timeout: 20_000 })
      assert.equal(status, 64, `a process marked as the helper “${role}” that nobody listens to ends at once`)
    }
  }
  note('a marked process without a known role and a parent does nothing but end')
}

try {
  checkHelpers()
  assert.deepEqual(traces(places, scope), [], 'something is installed here already')
  const began = Date.now()
  const account = options.account ? ['-Account', options.account] : []
  await runInstaller(first, '1', onWindows
    ? ['-Code', GOOD_CODE, '-Folder', office, '-Workspace', workspace.url, ...account]
    : ['--code', GOOD_CODE, '--folder', office, '--workspace', workspace.url])
  await fresh('the installed program reaches the workspace', 60)
  note('installed with the one line and connected', (Date.now() - began) / 1000)
  assert.equal(versionNow(), first.version)

  await answersEverything()
  note('list, grep and send over umlauts and a path of more than 260 characters')

  if (onWindows) checkWindows()

  const before = program()!
  kill(before.pid)
  note('back after the program was killed', (await until('a new program', 30, () => program() && program()!.pid !== before.pid)).seconds)
  await fresh('it reaches the workspace again', 60)
  const killed = program()!
  kill(killed.parent)
  note('back after the supervisor was killed', (await until('a new supervisor with a program below it', 150, () => supervised().some(({ parent }) => parent !== killed.parent))).seconds)
  await until('the program of the killed supervisor to end', 30, () => processesOf(places).every(({ pid }) => pid !== killed.pid))
  await fresh('it reaches the workspace again', 60)
  await answersEverything()

  workspace.update = second.offer
  const offered = Date.now()
  await answered('list', { folder: 'Projekte' })
  await until('the new version', 180, () => versionNow() === second.version)
  note('updated to the later version', (Date.now() - offered) / 1000)
  await until('the new version to be settled', 30, () => readdirSync(join(places.dataFolder, 'versions')).join() === [second.version, 'state.json'].sort().join() && !JSON.parse(readFileSync(join(places.dataFolder, 'versions', 'state.json'), 'utf8')).trying)
  await answersEverything()

  workspace.update = broken.offer
  const failing = Date.now()
  await answered('list', { folder: 'Projekte' })
  await until('the broken version to be left', 180, () => broken.version in JSON.parse(readFileSync(join(places.dataFolder, 'versions', 'state.json'), 'utf8')).failed)
  await fresh('the version before it is back', 60)
  assert.equal(versionNow(), second.version)
  note('went back from a broken version', (Date.now() - failing) / 1000)
  workspace.update = first.offer
  await answersEverything()
  await fresh('another round', 60)
  assert.equal(versionNow(), second.version, 'it never goes to an earlier version')
  note('never goes to an earlier version')

  await runInstaller(first, '1', [])
  await fresh('it runs again after the installer was run once more', 60)
  assert.equal(versionNow(), second.version)
  note('running an earlier installer again keeps the later version and the connection')

  await run(places.program, ['uninstall', '--yes'])
  await until('nothing to be left', 60, () => traces(places, scope).length === 0 && processesOf(places).length === 0)
  assert(workspace.left, 'the workspace was told')
  assert(existsSync(join(office, '2024_017 Größenstraße', 'Protokoll Übergabe.txt')))
  note('removed without a trace; the office’s files are untouched')
  console.log(JSON.stringify({ mostProcesses: most, times }, null, 2))
} catch (error) {
  for (const file of ['service.log', 'file-server.log']) {
    const path = join(places.dataFolder, 'log', file)
    if (existsSync(path)) console.error(`--- ${file}\n${readFileSync(path, 'utf8').slice(-6_000)}`)
  }
  console.error('--- processes', processesOf(places), '--- left', traces(places, scope))
  if (existsSync(places.program)) spawnSync(places.program, ['uninstall', '--yes'], { stdio: 'inherit', timeout: 120_000 })
  throw error
} finally {
  clearInterval(watching)
  await workspace.stop()
  downloads.close()
  downloads.closeAllConnections()
  rmSync(base, { recursive: true, force: true })
}

function checkWindows(): void {
  const seen = JSON.parse(
    powershell(
      `$task = Get-ScheduledTask -TaskName $env:TITLE
$processes = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:PROGRAM })
$entry = Get-ItemProperty ('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\' + $env:TITLE)
$readers = (Get-Acl -LiteralPath $env:DATA).Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Sort-Object -Unique
ConvertTo-Json -Compress -Depth 4 @{
  triggers = @($task.Triggers | ForEach-Object { $_.CimClass.CimClassName })
  logon = "$($task.Principal.LogonType)"
  sessions = @($processes | ForEach-Object { $_.SessionId } | Sort-Object -Unique)
  owner = @($processes | ForEach-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid } | Sort-Object -Unique)
  readers = @($readers)
  publisher = $entry.Publisher; shown = $entry.DisplayVersion; quiet = $entry.QuietUninstallString
  product = (Get-Item -LiteralPath $env:PROGRAM).VersionInfo.ProductName
}`,
      { TITLE: places.service, PROGRAM: places.program, DATA: places.dataFolder },
    ),
  ) as { triggers: string[]; logon: string; sessions: number[]; owner: string[]; readers: string[]; shown: string; product: string }
  console.log(seen)
  assert(seen.triggers.includes('MSFT_TaskBootTrigger'), 'it starts with the computer')
  assert.deepEqual(seen.sessions, [0], 'it runs where nobody is signed in')
  assert.equal(seen.logon, options.account ? 'Password' : 'ServiceAccount')
  if (!options.account) assert.deepEqual(seen.owner, ['S-1-5-18'])
  assert.deepEqual(seen.readers.filter((sid) => !['S-1-5-18', 'S-1-5-32-544'].includes(sid)).length, options.account ? 1 : 0, 'only administrators and the service read its data')
  assert.equal(seen.shown, first.version)
  assert.equal(seen.product, places.service)
  note('starts at boot, in session 0, data closed to everybody else, shown in Apps')
}
