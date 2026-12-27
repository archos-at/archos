#!/usr/bin/env node
/**
 * Write (or rewrite) the `// @disk-inputs:` line of every spec that reads the
 * tree from disk, itself or through what it imports, from what each one read
 * in a recorded run.
 *
 *   node scripts/declare-disk-inputs.mjs                 # the whole suite
 *   node scripts/declare-disk-inputs.mjs src/a.spec.ts   # just these
 *
 * The line is what `ci/pr_selection.py` selects on, and
 * `config/test-runner/disk-inputs.ts` fails a spec that reads outside it, or
 * reads anything without one. Run this when that check names a path, then read
 * the new line before committing it: a walker that reads a whole directory is
 * declared as `dir/**`, which is correct and also the widest it can be. A glob
 * already on the line stays, since some reads (a computed require,
 * `import.meta.glob`) never reach the record.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const UI = path.resolve(import.meta.dirname, '..')
const OUT = path.join(UI, '.disk-inputs')
const SPAWNS = /['"](?:node:)?child_process['"]/
const LINE = /^\s*\/\/\s*@disk-inputs:.*\n/gm
const MOST_INPUTS = 60

/** The fewest globs that cover every read: a directory that was read covers everything below it, and `.` the whole tree. */
export function globsFor(reads, isDirectory) {
  if (reads.includes('.')) return ['**']
  const directories = reads.filter(isDirectory).sort((a, b) => a.length - b.length)
  const kept = []
  for (const dir of directories) if (!kept.some((top) => dir === top || dir.startsWith(`${top}/`))) kept.push(dir)
  const under = (read) => kept.some((dir) => read === dir || read.startsWith(`${dir}/`))
  const files = reads.filter((read) => !under(read) && !/(^|\/)__snapshots__\//.test(read))
  return [...kept.map((dir) => `${dir}/**`), ...files].sort()
}

/** The spec's source with exactly one declaration, after any leading shebang or environment pragma. */
export function withDeclaration(source, globs) {
  const bare = source.replace(LINE, '')
  const line = `// @disk-inputs: ${globs.join(', ')}\n`
  const lines = bare.split('\n')
  let at = 0
  while (at < lines.length && /^(#!|\/\/\s*@vitest-environment|\/\*\*?\s*@vitest-environment.*\*\/\s*$)/.test(lines[at])) at++
  lines.splice(at, 0, line.trimEnd())
  return lines.join('\n')
}

export function declaredIn(source) {
  const line = /^\s*\/\/\s*@disk-inputs:\s*(.+)$/m.exec(source)?.[1] ?? ''
  return line.split(',').map((glob) => glob.trim()).filter(Boolean)
}

export function topFolders(globs) {
  const tops = globs.map((glob) => {
    const parts = glob.split('/')
    const first = parts.findIndex((part) => part !== '..')
    return first >= parts.length - 1 ? glob : `${parts.slice(0, first + 1).join('/')}/**`
  })
  return [...new Set(tops)].sort()
}

export function nextDeclaration(source, reads, isDirectory) {
  const found = [...new Set([...declaredIn(source), ...globsFor(reads, isDirectory)])].sort()
  return found.length > MOST_INPUTS ? topFolders(found) : found
}

function main(argv) {
  rmSync(OUT, { recursive: true, force: true })
  const run = spawnSync('bun', ['run', 'test:specs', '--parallel=8', ...argv.map((spec) => `./${spec}`)], {
    cwd: UI,
    stdio: 'inherit',
    env: { ...process.env, DISK_INPUTS: 'record' },
  })
  if (run.status !== 0) console.warn('some specs failed; their reads are recorded all the same')
  const recorded = existsSync(OUT) ? readdirSync(OUT).map((name) => JSON.parse(readFileSync(path.join(OUT, name), 'utf8'))) : []
  const reads = new Map(recorded.map((record) => [record.spec, record.reads]))
  const isDirectory = (read) => existsSync(path.join(UI, read)) && statSync(path.join(UI, read)).isDirectory()
  let written = 0
  for (const spec of argv.length ? argv : [...reads.keys()].sort()) {
    if (!reads.has(spec)) {
      console.warn(`no record for ${spec} (did it run?)`)
      continue
    }
    const file = path.join(UI, spec)
    if (!existsSync(file)) continue
    const source = readFileSync(file, 'utf8')
    const globs = nextDeclaration(source, reads.get(spec), isDirectory)
    let next = source.replace(LINE, '')
    if (SPAWNS.test(source)) {
      if (globs.length) console.warn(`${spec} starts a process; it stays undeclared and runs on every selection`)
    } else if (globs.length) {
      next = withDeclaration(source, globs)
    }
    if (next === source) continue
    writeFileSync(file, next)
    written++
  }
  rmSync(OUT, { recursive: true, force: true })
  console.log(`rewrote the @disk-inputs line of ${written} of ${reads.size} recorded specs`)
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2))
