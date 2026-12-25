// @vitest-environment node
/**
 * The blast-radius ratchet's arithmetic: who reaches what, and what fails.
 *
 * The graph itself is esbuild's; what is ours is counting the specs above each
 * module and deciding when a count is a regression. A ratchet that cannot fail
 * is decoration, so the failing cases are the ones pinned here.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  RECORD_FLOOR,
  THRESHOLD,
  baselineOf,
  ceilingOf,
  importGraph,
  leavesOf,
  specFiles,
  specReach,
  violations,
  widestImporters,
} from './blast-radius.mjs'

const input = (...imports) => ({
  imports: imports.map((path) => ({ path, kind: 'import-statement' })),
})

describe('specFiles', () => {
  it('finds a spec in a folder nobody listed, and none the runner leaves out', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'spec-files-'))
    try {
      for (const file of ['brand-new/deep/a.spec.ts', 'b.spec.mjs', 'e2e/c.spec.ts', 'x/node_modules/d.spec.ts', 'eslint-rules/e.spec.mjs']) {
        mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        writeFileSync(path.join(root, file), '')
      }
      expect(specFiles(root)).toEqual(['b.spec.mjs', 'brand-new/deep/a.spec.ts'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('importGraph', () => {
  it('holds every entry point with what it imports, and nothing of its own', async () => {
    const entries = ['scripts/blast-radius.spec.mjs', 'scripts/spec-workers.spec.mjs']
    const inputs = await importGraph(entries)
    expect(Object.keys(inputs).sort()).toEqual([
      'scripts/blast-radius.mjs',
      'scripts/blast-radius.spec.mjs',
      'scripts/spec-workers.mjs',
      'scripts/spec-workers.spec.mjs',
    ])
    expect(inputs[entries[1]].imports.filter((edge) => !edge.external).map((edge) => edge.path)).toEqual(['scripts/spec-workers.mjs'])
  })
})

describe('widestImporters', () => {
  it('names the modules a reach comes through, widest first, and no spec', () => {
    const inputs = {
      'a.spec.ts': input('hub.ts', 'leaf.ts'),
      'b.spec.ts': input('hub.ts'),
      'c.spec.ts': input('side.ts'),
      'hub.ts': input('leaf.ts'),
      'side.ts': input('leaf.ts'),
      'leaf.ts': input(),
    }
    expect(widestImporters('leaf.ts', inputs, specReach(inputs))).toEqual(['hub.ts (2)', 'side.ts (1)'])
  })
})

describe('specReach', () => {
  it('counts every spec above a module, through any number of importers', () => {
    const reach = specReach({
      'src/a.spec.ts': input('src/feature.ts'),
      'src/b.spec.tsx': input('src/hub.ts'),
      'src/feature.ts': input('src/hub.ts'),
      'src/hub.ts': input(),
    })

    expect(reach).toEqual({ 'src/feature.ts': 1, 'src/hub.ts': 2 })
  })

  it('ignores a package, which no change in this tree can move', () => {
    const reach = specReach({
      'src/a.spec.ts': { imports: [{ path: 'react', kind: 'import-statement', external: true }] },
    })

    expect(reach).toEqual({})
  })
})

describe('leavesOf', () => {
  it('names the modules that import nothing of ours, and no spec', () => {
    const leaves = leavesOf({
      'src/a.spec.ts': input('src/hub.ts'),
      'src/hub.ts': input('src/leaf.ts'),
      'src/leaf.ts': { imports: [{ path: 'zod', kind: 'import-statement', external: true }] },
      'src/data.json': input(),
    })

    expect([...leaves].sort()).toEqual(['src/data.json', 'src/leaf.ts'])
  })
})

describe('violations', () => {
  it('fails a module that became a hub without being recorded, past the same slack a hub has', () => {
    const limit = ceilingOf(THRESHOLD)

    expect(violations({ 'src/new.ts': limit }, {})).toEqual([])
    expect(violations({ 'src/new.ts': limit + 1 }, {})).toEqual([
      `src/new.ts: a new hub, reached by ${limit + 1} specs (limit ${limit})`,
    ])
  })

  it('lets a hub grow by its slack, as new specs arrive, and fails it past that', () => {
    expect(violations({ 'src/hub.ts': 550 }, { 'src/hub.ts': 500 })).toEqual([])
    expect(violations({ 'src/hub.ts': 551 }, { 'src/hub.ts': 500 })).toEqual([
      'src/hub.ts: reached by 551 specs, was 500 (ceiling 550)',
    ])
  })

  it('passes a module below the threshold that nothing recorded', () => {
    expect(violations({ 'src/leaf.ts': THRESHOLD - 1 }, {})).toEqual([])
  })

  it('lets every count grow with the suite, and holds the growth beyond it', () => {
    expect(violations({ 'src/hub.ts': 605 }, { 'src/hub.ts': 500 }, 1.1)).toEqual([])
    expect(violations({ 'src/hub.ts': 606 }, { 'src/hub.ts': 500 }, 1.1)).toHaveLength(1)
    expect(violations({ 'src/new.ts': ceilingOf(THRESHOLD * 1.1) }, {}, 1.1)).toEqual([])
  })
})

describe('baselineOf', () => {
  it('records every module from the floor up, so one just under the threshold has its slack', () => {
    expect(
      baselineOf({
        'src/b.ts': RECORD_FLOOR,
        'src/a.ts': THRESHOLD + 1,
        'src/leaf.ts': RECORD_FLOOR - 1,
      })
    ).toEqual({
      'src/a.ts': THRESHOLD + 1,
      'src/b.ts': RECORD_FLOOR,
    })
  })
})
