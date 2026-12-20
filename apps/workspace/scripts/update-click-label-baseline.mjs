// Rewrites eslint-rules/click-label-baseline.json from the tree: the number of unlabelled controls per file.
// Run it after labelling controls (the count may only fall); `--check` fails when a file's count rose.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKSPACE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = path.join(WORKSPACE, 'eslint-rules', 'click-label-baseline.json')
const OXLINT = path.join(WORKSPACE, 'node_modules', 'oxlint', 'bin', 'oxlint')

function counts() {
  let output
  try {
    output = execFileSync(OXLINT, ['--format', 'json', 'app', 'ui', 'shared'], {
      cwd: WORKSPACE,
      env: { ...process.env, CLICK_LABEL_BASELINE: 'none' },
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    })
  } catch (error) {
    output = error.stdout
  }
  const result = JSON.parse(output)
  const perFile = {}
  for (const diagnostic of result.diagnostics ?? []) {
    if (!String(diagnostic.code ?? '').includes('click-label')) continue
    const file = diagnostic.filename.split(path.sep).join('/')
    perFile[file] = (perFile[file] ?? 0) + 1
  }
  return Object.fromEntries(Object.entries(perFile).sort(([a], [b]) => a.localeCompare(b)))
}

const now = counts()
const before = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {}
const rose = Object.entries(now).filter(([file, count]) => count > (before[file] ?? 0))
if (process.argv.includes('--check')) {
  if (rose.length) {
    console.error(`click labels: these files gained unlabelled controls: ${rose.map(([f]) => f).join(', ')}`)
    process.exit(1)
  }
} else {
  const kept = Object.fromEntries(Object.entries(now).map(([file, count]) => [file, Math.min(count, before[file] ?? count)]))
  fs.writeFileSync(BASELINE, `${JSON.stringify(kept, null, 2)}\n`)
  const total = Object.values(kept).reduce((sum, count) => sum + count, 0)
  console.log(`click labels: ${total} unlabelled controls in ${Object.keys(kept).length} files`)
}
