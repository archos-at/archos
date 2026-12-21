/**
 * @vitest-environment node
 */
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { callsTo, parseSource, ts } from '@/test-utils/source-ast'
import { CARRIED_STATE, RESULTS_DIR } from './carried-state'

const UI_ROOT = path.resolve(__dirname, '..', '..')
const RUNNER = 'config/test-runner'
const FIXTURES = `${RUNNER}/fixtures/carried-state`
const HOW =
  'bun test --parallel gives each spec file a new process, globalThis and module registry, so a baseline kept on any ' +
  'of them is recorded anew by every file and restores nothing. Keep it on the worker-shared object it describes, ' +
  'as config/test-runner/dom-baseline.ts keeps it on the prototype'

type Found = { pid: number; afterLeave: boolean; left: string[] }

const { TOML } = (globalThis as unknown as { Bun: { TOML: { parse(text: string): unknown } } }).Bun

const testConfig = () => (TOML.parse(readFileSync(path.join(UI_ROOT, 'bunfig.toml'), 'utf8')) as { test: Record<string, unknown> }).test

async function nextFileFinds(withPreloads: boolean): Promise<string[]> {
  const dir = mkdtempSync(path.join(tmpdir(), 'carried-state-'))
  try {
    const { pathIgnorePatterns: _ignored, preload, ...test } = testConfig()
    if (withPreloads) test.preload = (preload as string[]).map((file) => path.resolve(UI_ROOT, file))
    const config = path.join(dir, 'bunfig.toml')
    writeFileSync(config, `[test]\n${Object.entries(test).map(([key, value]) => `${key} = ${JSON.stringify(value)}`).join('\n')}\n`)
    const files = readdirSync(path.join(UI_ROOT, FIXTURES)).sort().map((file) => `./${FIXTURES}/${file}`)
    await promisify(execFile)(process.execPath, ['test', `--config=${config}`, '--parallel=1', ...files], {
      cwd: UI_ROOT,
      env: { ...process.env, [RESULTS_DIR]: dir },
      timeout: 120_000,
    })
    const leave = JSON.parse(readFileSync(path.join(dir, 'leave.json'), 'utf8')) as { pid: number }
    const found = JSON.parse(readFileSync(path.join(dir, 'find.json'), 'utf8')) as Found
    if (found.pid !== leave.pid || !found.afterLeave) {
      throw new Error(`${FIXTURES}: the finding file did not run after the leaving file in the same worker, so this check proves nothing`)
    }
    return found.left
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function carriedKeys(): { file: string; key: string }[] {
  return readdirSync(path.join(UI_ROOT, RUNNER))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .flatMap((file) =>
      callsTo(parseSource(`${RUNNER}/${file}`, UI_ROOT), 'for')
        .filter((call) => call.expression.getText() === 'Symbol.for' && call.arguments[0] && ts.isStringLiteralLike(call.arguments[0]))
        .map((call) => ({ file: `${RUNNER}/${file}`, key: (call.arguments[0] as ts.StringLiteralLike).text })),
    )
}

describe('state a spec file leaves behind for the next file of its worker', () => {
  it('is put back before the next file, by the preload that resets it or by the runner', async () => {
    const left = await nextFileFinds(true)
    const unreset = CARRIED_STATE.filter((state) => left.includes(state.name)).map(
      (state) =>
        typeof state.resetBy === 'string'
          ? `${state.name}: the runner no longer gives each file its own. Add a per-file reset to a preload and point resetBy at it`
          : `${state.name}: ${state.resetBy.preload} does not restore it. ${HOW}`,
    )
    expect(unreset).toEqual([])
  }, 180_000)

  it('reaches the next file without the preloads exactly where a preload claims to reset it', async () => {
    const left = await nextFileFinds(false)
    const wrong = CARRIED_STATE.flatMap((state) => {
      const shared = left.includes(state.name)
      if (typeof state.resetBy === 'string' && shared) {
        return [`${state.name}: the worker now shares it from file to file. Add a per-file reset to a preload (${HOW}) and point resetBy at it`]
      }
      if (typeof state.resetBy !== 'string' && !shared) {
        return [`${state.name}: no file sees it without ${state.resetBy.preload}, so its leak proves nothing. Leave it on an object the worker shares`]
      }
      return []
    })
    expect(wrong).toEqual([])
  }, 180_000)

  it('covers every baseline a preload carries from file to file', () => {
    const registered = new Set(CARRIED_STATE.flatMap((state) => (typeof state.resetBy === 'string' ? [] : [state.resetBy.key])))
    const uncovered = carriedKeys()
      .filter(({ key }) => !registered.has(key))
      .map(
        ({ file, key }) =>
          `${file} carries Symbol.for('${key}') from file to file, and no state in ${RUNNER}/carried-state.ts leaves ` +
          `what it resets behind, so nothing proves the reset runs. Add one with resetBy { preload: '${file}', key: '${key}' }`,
      )
    expect(uncovered).toEqual([])
  })

  it('names only resets a preload still has', () => {
    const carried = new Set(carriedKeys().map(({ file, key }) => `${file} ${key}`))
    const stale = CARRIED_STATE.flatMap((state) =>
      typeof state.resetBy === 'string' || carried.has(`${state.resetBy.preload} ${state.resetBy.key}`)
        ? []
        : [`${state.name}: ${state.resetBy.preload} no longer carries Symbol.for('${state.resetBy.key}'). Point resetBy at the reset that does`],
    )
    expect(stale).toEqual([])
  })
})
