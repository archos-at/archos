/**
 * @vitest-environment node
 *
 * The `bff-jobs` slice bundle builds, and PLAIN NODE loads it (ADR-0079,
 * amendment 1). Each assertion is a failure the bundle met on its way here:
 * `server-only` throwing on import, `next/server` without its file name, the
 * AuthKit build importing `next/cache` the same way, a CommonJS package's
 * named export, JSX compiled for development. All of them pass `bun build` and
 * fail only when Node loads the result, so this loads it in a real Node
 * process, never through Vite, which forgives every one of them.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { DockerfileParser } from 'dockerfile-ast'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const UI_ROOT = path.resolve(import.meta.dirname, '..')
const CACHE = path.join(UI_ROOT, 'node_modules', '.cache')

/** Imports the bundle and every package it imports only on demand, in Node. */
const PROBE = `
const file = process.argv[1]
const bundle = await import(file)
const source = (await import('node:fs')).readFileSync(file, 'utf8')
const lazy = [...source.matchAll(/(?:import|__require)\\("([^".][^"]*)"\\)/g)].map((m) => m[1])
const failed = []
for (const specifier of new Set(lazy)) {
  try { await import(specifier) } catch (error) { failed.push(specifier + ': ' + error.message.slice(0, 200)) }
}
console.log(JSON.stringify({ exports: Object.keys(bundle).sort(), lazy: [...new Set(lazy)], failed }))
`

describe('the bff-jobs slice bundle', () => {
  let dir
  let file
  let build

  beforeAll(() => {
    mkdirSync(CACHE, { recursive: true })
    dir = mkdtempSync(path.join(CACHE, 'jobs-bundle-spec-'))
    build = spawnSync('bun', ['scripts/build-jobs-bundle.ts', '--outdir', dir], { cwd: UI_ROOT, encoding: 'utf8' })
    file = path.join(dir, 'slice.mjs')
  }, 120_000)

  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('builds', () => {
    expect(build.status, build.stderr).toBe(0)
  })

  it('loads in plain Node and exports what the job worker calls', () => {
    const probe = spawnSync(process.execPath, ['--input-type=module', '-e', PROBE, file], {
      cwd: UI_ROOT,
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'production' },
    })
    expect(probe.status, probe.stderr).toBe(0)
    const result = JSON.parse(probe.stdout.trim().split('\n').at(-1))
    expect(result.exports).toEqual(expect.arrayContaining(['initSliceHost', 'startJobWorker', 'shutdownSliceHost', 'rederiveBuildingClasses', 'frameCameraLessViews', 'narrowAnnotations']))
    expect(result.lazy.length).toBeGreaterThan(0)
    expect(result.failed).toEqual([])
  }, 120_000)

  it('is compiled for production', () => {
    const source = readFileSync(file, 'utf8')
    expect(source).not.toContain('react/jsx-dev-runtime')
    expect(source.match(/from "next\/[a-z-]+"/g) ?? []).toEqual([])
  })

  it('is built into the image and copied to where the runner imports it from', () => {
    const instructions = DockerfileParser.parse(
      readFileSync(path.join(UI_ROOT, 'deploy', 'Dockerfile'), 'utf8')
    ).getInstructions()
    const runs = instructions.filter((i) => i.getKeyword() === 'RUN').map((i) => i.getArgumentsContent())
    const copies = instructions
      .filter((i) => i.getKeyword() === 'COPY')
      .map((i) => ({
        flags: i.getFlags().map((flag) => flag.getName()),
        from: i.getFlags().find((flag) => flag.getName() === 'from')?.getValue(),
        paths: i.getArguments().map((a) => a.getValue()),
      }))

    expect(runs).toContain('bun scripts/build-jobs-bundle.ts')
    expect(copies).toContainEqual({ flags: ['link', 'from', 'chown'], from: 'builder', paths: ['/app/dist-jobs', './dist-jobs'] })
  })
})
