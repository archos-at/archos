import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readSource } from '../folder.mjs'

export const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const REPO = resolve(PACKAGE, '../..')
export const DEFAULT = join(PACKAGE, 'default')
const SNAPSHOTS = join(PACKAGE, 'test/snapshots')
const FONTS = ['GeneralSans-Regular.ttf', 'GeneralSans-Semibold.ttf', 'SourceCodePro-Regular.ttf', 'FFL.txt', 'OFL.txt']

export const defaultSource = () => readSource(DEFAULT)

export function officeSource() {
  const source = readSource(join(PACKAGE, 'test/fixtures/office'))
  for (const name of FONTS) source.files.set(`fonts/${name}`, readFileSync(join(DEFAULT, 'fonts', name)))
  return source
}

export const clone = (value) => structuredClone(value)
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function snapshotOf(path, content) {
  if (typeof content !== 'string') return [`${path}.sha256`, `${sha256(content)}\n`]
  return [path, content.replace(/base64,([A-Za-z0-9+/=]+)/g, (_, data) => `sha256:${sha256(Buffer.from(data, 'base64'))}`)]
}

/** Compares each compiled file with test/snapshots/<name>/; UPDATE_SNAPSHOTS=1 rewrites them. Data URLs by digest. */
export function matchSnapshots(name, files) {
  const mismatches = []
  const wanted = new Map([...files].map(([path, content]) => snapshotOf(path, content)))
  for (const [path, content] of wanted) {
    const file = join(SNAPSHOTS, name, path)
    if (process.env.UPDATE_SNAPSHOTS === '1') {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, content)
    } else if (!existsSync(file) || readFileSync(file, 'utf8') !== content) mismatches.push(path)
  }
  const kept = existsSync(join(SNAPSHOTS, name)) ? listed(join(SNAPSHOTS, name)) : []
  return [...mismatches, ...kept.filter((path) => !wanted.has(path)).map((path) => `${path} (no longer compiled)`)]
}

function listed(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listed(join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`],
  )
}

/** A library from an app's own node_modules, or null when that app's dependencies are not installed. */
export function fromApp(app, name) {
  const require = createRequire(join(REPO, app, 'package.json'))
  try {
    return require(name)
  } catch {
    return null
  }
}

export function requireOrSkip(t, library, what) {
  if (library) return true
  if (process.env.CI) throw new Error(`${what} is not installed, and CI must run this test`)
  t.skip(`${what} is not installed`)
  return false
}
