import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { describe, expect, it, onTestFinished } from 'vitest'
import { HelperPool, MOST_HELPERS } from '../src/helpers/pool.ts'
import { HELPER_MARK } from '../src/helpers/role.ts'
import { identityOf, statInPlace } from '../src/folders/anchored.ts'
import { madePdf } from './made-files.ts'
import { office, put, temporaryFolder } from './office.ts'

const onLinux = process.platform === 'linux'

/** Every process below one, however deep. */
function descendants(of: number): { pid: number; marked: boolean }[] {
  const parents = new Map<number, number>()
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue
    try {
      parents.set(Number(name), Number(/\) \S+ (\d+)/.exec(readFileSync(`/proc/${name}/stat`, 'utf8'))?.[1]))
    } catch {
      // It has ended meanwhile.
    }
  }
  const below = (pid: number): number[] => [...parents].filter(([, parent]) => parent === pid).flatMap(([child]) => [child, ...below(child)])
  return below(of).map((pid) => {
    try {
      return { pid, marked: readFileSync(`/proc/${pid}/environ`, 'utf8').includes(`${HELPER_MARK}=`) }
    } catch {
      return { pid, marked: false }
    }
  })
}

function pool(role: 'look' | 'extract', most: number): HelperPool {
  const made = new HelperPool(role, { most })
  onTestFinished(() => made.stop())
  return made
}

const SLOW = { silentMs: 30_000 }

describe('helper processes', () => {
  it.skipIf(!onLinux)('are never more than there may be, whatever is asked, and start none themselves', async () => {
    const root = temporaryFolder()
    put(root, { 'a.pdf': madePdf([{ text: ['a'] }]) })
    const real = path.join(root, 'a.pdf')
    const task = { real, identity: identityOf(statInPlace(real)), kind: 'pdf' }
    const [look, one, two] = [pool('look', 20), pool('extract', 20), pool('extract', 20)]
    let most = 0
    const watching = setInterval(() => {
      const now = descendants(process.pid).filter(({ marked }) => marked)
      most = Math.max(most, now.length)
      for (const { pid } of now) expect(descendants(pid)).toEqual([])
    }, 50)
    const shared = { shared: { name: 'x', path: root }, known: false }
    await Promise.all(Array.from({ length: 60 }, (_, index) => (index % 3 === 0 ? look.run('state', shared, SLOW) : (index % 3 === 1 ? one : two).run('extract', task, SLOW))))
    clearInterval(watching)
    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThanOrEqual(MOST_HELPERS)
  }, 60_000)

  it('is ended when nobody waits any more; the next one goes on', async () => {
    const root = temporaryFolder()
    const look = pool('look', 1)
    const task = { shared: { name: 'x', path: root }, known: false }
    await expect(look.run('nonsense', task, SLOW)).rejects.toThrow(/no task/)
    const stop = new AbortController()
    const waiting = [look.run('state', task, { ...SLOW, signal: stop.signal }), look.run('state', task, { ...SLOW, signal: stop.signal })]
    stop.abort(new Error('withdrawn'))
    for (const one of await Promise.allSettled(waiting)) expect(one).toMatchObject({ status: 'rejected', reason: { message: 'withdrawn' } })
    await expect(look.run('state', task, SLOW)).resolves.toMatchObject({ unreachable: false })
  })

  it('that would take all the memory there is takes only itself down', async () => {
    const { projects, call } = office()
    put(projects, { 'P/Bombe.pdf': madePdf([{ unpacks: 4 * 1024 ** 3 }]), 'P/Plan.pdf': madePdf([{ text: ['T04'] }]) })
    const began = Date.now()
    expect((await call('read', { folder: 'Projekte/P', paths: ['Bombe.pdf', 'Plan.pdf'] }, { deadline: new Date(began + 55_000) })).files).toMatchObject([{ problem: 'unreadable' }, { text: [{ text: 'T04' }] }])
    const again = Date.now()
    expect((await call('grep', { folder: 'Projekte/P', pattern: 'T04' })).without_text).toEqual({ count: 1, paths: ['Bombe.pdf'] })
    expect(Date.now() - again, 'nobody opens it a second time').toBeLessThan(2000)
  }, 60_000)
})

const program = process.env.FILE_SERVER_PROGRAM

it('ends by itself once it is stopped', () => {
  const root = temporaryFolder()
  put(root, { 'P/a.txt': 'Tür' })
  const script = `const { start } = await import(${JSON.stringify(new URL('../src/server.ts', import.meta.url).href)})
const server = start({ folders: [{ name: 'P', path: ${JSON.stringify(path.join(root, 'P'))}, saves: false }], hidden: [], dataFolder: ${JSON.stringify(path.join(root, 'data'))}, readAhead: false })
await server.callTool('grep', { folder: 'P', pattern: 'tuer' })
await server.stop()
console.log('stopped')`
  const { status, stdout } = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], { encoding: 'utf8', timeout: 20_000 })
  expect({ status, stdout }).toEqual({ status: 0, stdout: 'stopped\n' })
}, 30_000)

/** The real thing, built with `node build/build.mjs`: only there arguments are shifted. */
describe.skipIf(!program || !onLinux)('the single executable', () => {
  it.each([undefined, '', 'nonsense', 'look', 'extract'])('marked as “%s” with nobody listening ends at once and starts nothing', (role) => {
    const { status, signal } = spawnSync(program as string, role === undefined ? ['--version'] : ['mcp', '--folder', '/tmp'], { env: { PATH: '/usr/bin', ...(role === undefined ? {} : { [HELPER_MARK]: role }) }, timeout: 10_000 })
    expect({ status, signal }).toEqual({ status: role === undefined ? 0 : 64, signal: null })
  })

  it('answers over stdio with a handful of processes, and leaves none behind', async () => {
    const root = temporaryFolder()
    put(root, Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`Projekte/P/${index}.pdf`, madePdf([{ text: [`Die Tür T${index}`] }, 'scan'])])))
    put(root, { 'Projekte/P/Protokoll.docx': readFileSync(fileURLToPath(new URL('files/minutes.docx', import.meta.url))) })
    const transport = new StdioClientTransport({ command: program as string, args: ['mcp', '--folder', path.join(root, 'Projekte')], env: { HOME: root, XDG_DATA_HOME: root, PATH: '/usr/bin' }, stderr: 'inherit' })
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(transport)
    const pid = transport.pid as number
    let most = 0
    const watching = setInterval(() => {
      const now = descendants(pid)
      most = Math.max(most, now.length)
      if (now.length > MOST_HELPERS) for (const one of [pid, ...now.map((each) => each.pid)]) process.kill(one, 'SIGKILL')
    }, 20)
    const { tools } = await client.listTools()
    expect(tools.map(({ name }) => name).sort()).toEqual(['glob', 'grep', 'list', 'read'])
    const found = await client.callTool({ name: 'grep', arguments: { folder: 'Projekte/P', pattern: 'tuer t04' } })
    expect(found.structuredContent).toMatchObject({ total: 1, searched: 61, complete: true, files: [{ path: 'Protokoll.docx' }] })
    const many = await Promise.all(Array.from({ length: 8 }, (_, index) => client.callTool({ name: 'grep', arguments: { folder: 'Projekte/P', pattern: `T${index + 10}`, output_mode: 'content' } })))
    for (const one of many) expect(one.structuredContent).toMatchObject({ total: 1 })
    expect((await client.callTool({ name: 'list', arguments: { folder: 'Projekte/../..' } })).isError).toBe(true)
    clearInterval(watching)
    const helpers = descendants(pid).map((each) => each.pid)
    expect(helpers.length).toBeGreaterThan(0)
    await client.close()
    await expect.poll(() => [pid, ...helpers].filter((one) => existsSync(`/proc/${one}`)), { timeout: 10_000 }).toEqual([])
    expect(most).toBeLessThanOrEqual(MOST_HELPERS)
  }, 60_000)
})
