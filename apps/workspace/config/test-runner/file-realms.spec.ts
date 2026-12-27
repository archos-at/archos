// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const UI_ROOT = path.resolve(__dirname, '..', '..')
const FILES = 30
const SETTLED = 10
const JUDGED = 5
const REPORT = 'file-realm-report:'
const MOST_GLOBALS_ALIVE = 4
const MOST_HEAP_KEPT_PER_FILE = 512 * 1024

type Report = { globals: number; heap: number; inherited: string[] }

const renderingSpec = `
import { heapStats } from 'bun:jsc'
import { render, screen } from '@testing-library/react'
import { createElement } from 'react'

it('renders a button and reports what this process still holds', () => {
  const inherited = [
    'mark' in HTMLElement.prototype && 'a DOM prototype',
    process.env.FILE_REALM_MARK !== undefined && 'process.env',
    'fileRealmMark' in globalThis && 'globalThis',
    localStorage.length > 0 && 'localStorage',
    document.body.childElementCount > 0 && 'the page',
  ].filter(Boolean)
  Object.assign(HTMLElement.prototype, { mark: true })
  Object.assign(globalThis, { fileRealmMark: true })
  process.env.FILE_REALM_MARK = '1'
  localStorage.setItem('mark', '1')
  document.body.append(document.createElement('aside'))
  render(createElement('button', null, 'save'))
  expect(screen.getByRole('button')).toBeInTheDocument()
  setTimeout(() => document.title, 30)
  setInterval(() => document.title, 5)
  Bun.gc(true)
  const globals = (heapStats().objectTypeCounts as Record<string, number>).GlobalObject ?? 0
  console.log('${REPORT}' + JSON.stringify({ globals, heap: process.memoryUsage().heapUsed, inherited }))
})
`

function runInOneProcess(files: number): { status: number | null; reports: Report[]; output: string } {
  const parent = path.join(UI_ROOT, '.cache')
  mkdirSync(parent, { recursive: true })
  const dir = mkdtempSync(path.join(parent, 'file-realms-'))
  try {
    const specs = Array.from({ length: files }, (_, index) => {
      const file = path.join(dir, `f${String(index).padStart(3, '0')}.spec.tsx`)
      writeFileSync(file, renderingSpec)
      return `./${path.relative(UI_ROOT, file)}`
    })
    const env: NodeJS.ProcessEnv = { ...process.env, TZ: 'UTC', NODE_ENV: 'test' }
    for (const name of Object.keys(env)) if (name.startsWith('TEST_')) delete env[name]
    const run = spawnSync(process.execPath, ['test', '--isolate', '--timeout=50000', ...specs], {
      cwd: UI_ROOT,
      env,
      encoding: 'utf8',
      timeout: 120_000,
    })
    const output = `${run.stdout}${run.stderr}`
    const reports = output
      .split('\n')
      .filter((line) => line.includes(REPORT))
      .map((line) => JSON.parse(line.slice(line.indexOf(REPORT) + REPORT.length)) as Report)
    return { status: run.status, reports, output }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe(`${FILES} rendering spec files in one bun test --isolate process, under this app's bunfig`, () => {
  let run: ReturnType<typeof runInOneProcess>

  beforeAll(() => {
    run = runInOneProcess(FILES)
  }, 150_000)

  it('runs every file', () => {
    expect(run.status, run.output.slice(-4000)).toBe(0)
    expect(run.reports).toHaveLength(FILES)
  })

  it('runs no timer a file left pending once its page has closed', () => {
    expect(run.output).not.toContain('Unhandled error')
  })

  it('starts each file on a fresh page, whatever the file before it changed', () => {
    expect(run.reports.flatMap((report) => report.inherited)).toEqual([])
  })

  it('frees each file once it has run, so a big folder runs in bounded memory', () => {
    const settled = run.reports[SETTLED - 1]!
    const judged = run.reports.slice(-JUDGED)
    const leanest = judged.reduce((lean, report) => (report.heap < lean.heap ? report : lean))
    const filesSinceSettled = run.reports.indexOf(leanest) - run.reports.indexOf(settled)
    expect(Math.min(...judged.map((report) => report.globals))).toBeLessThanOrEqual(MOST_GLOBALS_ALIVE)
    expect((leanest.heap - settled.heap) / filesSinceSettled).toBeLessThan(MOST_HEAP_KEPT_PER_FILE)
  })
})
