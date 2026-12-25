#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const UI_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CATALOGUE = join(UI_ROOT, 'bff', 'html-views', 'view-libraries.json')
const OUT_DIR = join(UI_ROOT, 'public', 'view-libs')

async function stageLibrary({ package: name, files }, version) {
  const packageRoot = join(UI_ROOT, 'node_modules', name)
  const installed = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')).version
  if (installed !== version) {
    throw new Error(`${name} is ${installed} in node_modules, package.json pins ${version}`)
  }
  for (const [published, source] of Object.entries(files)) {
    const from = join(packageRoot, source)
    try {
      await stat(from)
    } catch {
      throw new Error(`${name}@${version} has no ${source}`)
    }
    const to = join(OUT_DIR, `${name}@${version}`, published)
    await mkdir(dirname(to), { recursive: true })
    await copyFile(from, to)
  }
  return `${name}@${version}`
}

async function stageFont({ family, source, sha256 }) {
  const from = join(UI_ROOT, source)
  const digest = createHash('sha256').update(await readFile(from)).digest('hex')
  if (!digest.startsWith(sha256)) {
    throw new Error(`${source} hashes to ${digest.slice(0, sha256.length)}, the catalogue names ${sha256}: update its sha256`)
  }
  const to = join(OUT_DIR, 'fonts', sha256, basename(source))
  await mkdir(dirname(to), { recursive: true })
  await copyFile(from, to)
  return family
}

async function main() {
  const { libraries, fonts } = JSON.parse(await readFile(CATALOGUE, 'utf8'))
  const { dependencies } = JSON.parse(await readFile(join(UI_ROOT, 'package.json'), 'utf8'))
  await rm(OUT_DIR, { recursive: true, force: true })
  const staged = []
  for (const library of libraries) staged.push(await stageLibrary(library, dependencies[library.package]))
  for (const font of fonts) staged.push(await stageFont(font))
  process.stdout.write(`✔ view libraries staged in public/view-libs: ${staged.join(', ')}\n`)
}

main().catch((error) => {
  process.stderr.write(`✖ failed to stage view libraries: ${error.message}\n`)
  process.exit(1)
})
