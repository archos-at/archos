/** Runs the image as `build/container/compose.yaml` does: a user of the NAS the image knows nothing of, nothing writable but its data, folders read-only. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { FakeWorkspace, GOOD_CODE } from '../fake-workspace.ts'
import { until } from './machine.ts'

const { values: options } = parseArgs({ options: { image: { type: 'string', default: 'file-server:latest' }, engine: { type: 'string', default: 'docker' } } })
const engine = (...args: string[]): string => execFileSync(options.engine, args, { encoding: 'utf8' }).trim()

const base = mkdtempSync(join(tmpdir(), 'Büro '))
chmodSync(base, 0o755)
const [projects, minutes] = [join(base, 'Projekte'), Buffer.from('Die Tür T04 wird als EI2 30-C ausgeführt.\n')]
mkdirSync(join(projects, '2024_017 Größenstraße'), { recursive: true })
writeFileSync(join(projects, '2024_017 Größenstraße', 'Protokoll Übergabe.txt'), minutes)

mkdirSync(join(projects, '99_Intern'))

const USER = '1026:100'
const workspace = await new FakeWorkspace().start()
const name = `file-server-test-${process.pid}`
const volume = `${name}-data`

async function answered(tool: string, args: Record<string, unknown>) {
  const { id, answer } = workspace.ask(tool, args, { seconds: 60 })
  const outcome = await answer
  assert.equal(outcome.outcome, 'completed', JSON.stringify(outcome))
  return { id, result: (outcome as { result: Record<string, unknown> }).result }
}

try {
  engine(
    'run', '--detach', '--name', name, '--hostname', 'buero-nas', '--network', 'host', '--user', USER,
    '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '256', '--memory', '2g',
    '--env', `FILE_SERVER_WORKSPACE=${workspace.url}`, '--env', `FILE_SERVER_CODE=${GOOD_CODE}`, '--env', 'FILE_SERVER_HIDE=99_Intern',
    '--volume', `${volume}:/data`, '--mount', `type=bind,source=${projects},target=/folders/Projekte,readonly`, options.image,
  )
  const { seconds } = await until('the container to reach the workspace', 60, () => workspace.syncs.length > 0)
  assert.deepEqual(workspace.connects.map((asked) => (asked as { name: string }).name), ['buero-nas'])
  assert.deepEqual(workspace.syncs[0]!.folders, [{ name: 'Projekte', saves: false, problem: null }])
  const folder = 'Projekte/2024_017 Größenstraße'
  const { files } = (await answered('grep', { folder, pattern: 'Tür T04' })).result as { files: { path: string }[] }
  assert.deepEqual(files.map(({ path }) => path), ['Protokoll Übergabe.txt'])
  const { id } = await answered('send', { folder, path: 'Protokoll Übergabe.txt', max_bytes: 1_000_000 })
  assert.deepEqual(workspace.received.get(id), minutes)
  assert.equal(engine('exec', name, '/file-server', 'status', '--json').includes('"state": "connected"'), true)

  const before = workspace.syncs.length
  const stopping = Date.now()
  engine('restart', '--time', '20', name)
  const restarted = (Date.now() - stopping) / 1000
  await until('it is back with the connection it kept', 60, () => workspace.syncs.length > before)
  assert.equal((await answered('list', { folder: 'Projekte' })).result.total, 1, 'the hidden folder is not there')
  assert.match(engine('exec', name, '/file-server', 'log'), /Protokoll Übergabe\.txt/)
  assert.equal(workspace.connects.length, 1, 'the code is used once')
  assert.equal(engine('inspect', '--format', '{{.Config.User}}', name), USER)
  console.log(JSON.stringify({ connected: `${seconds.toFixed(1)} s`, restarted: `${restarted.toFixed(1)} s` }))
} catch (error) {
  console.error(execFileSync(options.engine, ['logs', name], { encoding: 'utf8' }))
  throw error
} finally {
  engine('rm', '--force', name)
  engine('volume', 'rm', '--force', volume)
  await workspace.stop()
}
