import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { LogValue } from '../link/log.ts'
import { digest } from '../update/release.ts'
import { folderFor, hasFailed, programOf, readVersions, tryVersion } from '../update/versions.ts'
import { faultIn, supervise } from './supervise.ts'

const TIMES = { firstWaitMs: 20, longestWaitMs: 60, steadyMs: 5_000, reportInMs: 1_500, goodbyeMs: 1_000 }
const STAYS = "process.on('message', (said) => said === 'stop' && process.exit(0)); setInterval(() => {}, 1000)"

let data: string
let stop: AbortController
let ended: Promise<void>
let lines: { event: string; details?: Record<string, LogValue> }[]

beforeEach(() => {
  data = mkdtempSync(join(tmpdir(), 'supervise-'))
  stop = new AbortController()
  lines = []
})
afterEach(async () => {
  stop.abort()
  await ended
  rmSync(data, { recursive: true, force: true })
})

/** A program file that leaves a line with its name and process each time it starts. */
const content = (name: string, body: string) => `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(join(data, 'starts'))}, \`${name} \${process.pid}\\n\`)\n${body}\n`
function program(path: string, name: string, body: string): string {
  writeFileSync(path, content(name, body))
  chmodSync(path, 0o755)
  return path
}
function newVersion(version: string, body: string): void {
  folderFor(data, version)
  program(programOf(data, version), version, body)
  tryVersion(data, { version, sha256: digest(readFileSync(programOf(data, version))) })
}
const starts = () => (existsSync(join(data, 'starts')) ? readFileSync(join(data, 'starts'), 'utf8').trim().split('\n').map((line) => line.split(' ')) : [])
const names = () => starts().map(([name]) => name)
const events = () => lines.map(({ event }) => event)

function watch(body: string): void {
  const installed = program(join(data, 'installed'), 'installed', body)
  ended = supervise({ dataFolder: data, installed, run: ['run'], signal: stop.signal, times: TIMES, log: (event, details) => void lines.push({ event, details }) })
}

describe.skipIf(process.platform === 'win32')('the supervisor', () => {
  test('brings back a program that was killed', async () => {
    watch(STAYS)
    await vi.waitFor(() => expect(starts()).toHaveLength(1))
    process.kill(Number(starts()[0]![1]), 'SIGKILL')
    await vi.waitFor(() => expect(starts()).toHaveLength(2))
    expect(lines).toContainEqual({ event: 'program.ended', details: { code: null, signal: 'SIGKILL', fault: undefined } })
  })

  test('waits longer the more often it ends at once', async () => {
    watch("throw new TypeError('/srv/Projekte/Lindengasse.pdf')")
    await vi.waitFor(() => expect(starts().length).toBeGreaterThan(3), 5_000)
    const fault = lines.find(({ event }) => event === 'program.ended')?.details?.fault
    expect(fault).toMatch(/^TypeError at /)
    expect(fault).not.toMatch(/Lindengasse|\/srv/)
  })

  test('stops its program when it is stopped itself, and by force when it does not listen', async () => {
    watch("process.on('message', () => {}); process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)")
    await vi.waitFor(() => expect(starts()).toHaveLength(1))
    await sleep(200)
    stop.abort()
    await ended
    expect(() => process.kill(Number(starts()[0]![1]), 0)).toThrow()
  })

  test('changes to a new version when the running one asks, and keeps it once it has reported in', async () => {
    watch(`${STAYS}; setTimeout(() => process.send('restart'), 300)`)
    await vi.waitFor(() => expect(starts()).toHaveLength(1))
    newVersion('0.2.0', `${STAYS}; process.send('reported-in')`)
    await vi.waitFor(() => expect(readVersions(data)).toMatchObject({ current: { version: '0.2.0' }, trying: null }), 3_000)
    await sleep(TIMES.reportInMs + 300)
    expect(names()).toEqual(['installed', '0.2.0'])
  })

  test('goes back when a new version keeps ending', async () => {
    newVersion('0.2.0', 'process.exit(3)')
    watch(STAYS)
    await vi.waitFor(() => expect(names().at(-1)).toBe('installed'), 5_000)
    expect(names()).toEqual(['0.2.0', '0.2.0', '0.2.0', 'installed'])
    expect(hasFailed(data, '0.2.0')).toBe(true)
    expect(events()).toContain('version.left')
  })

  test('goes back when a new version runs but never reaches the workspace', async () => {
    newVersion('0.2.0', STAYS)
    watch(STAYS)
    await vi.waitFor(() => expect(names()).toEqual(['0.2.0', 'installed']), 5_000)
    expect(lines).toContainEqual({ event: 'version.left', details: { version: '0.2.0', reason: 'did not report in' } })
  })
})

test('a fault is told without what the message says', () => {
  expect(faultIn("/opt/x.cjs:1\nthrow new Error('Plan Müller.pdf')\n^\n\nError: Plan Müller.pdf\n    at read (/opt/file-server/x.cjs:3:7)\n    at node:internal/main:1:2")).toBe(
    'Error at read (x.cjs:3:7) at (main:1:2)',
  )
  expect(faultIn('')).toBeUndefined()
})
