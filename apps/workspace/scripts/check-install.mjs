import { existsSync, lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const FIX = 'Fix: task setup (every tier) or task workspace:install (the workspace app)'
const LOCKED = /^ {4}"([^"]+)": \["(?:[^"]+)@(\d[^"@]*)"/gm

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

const isLink = (file) => lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false

export function installProblem(root) {
  const modules = path.join(root, 'node_modules')
  if (isLink(modules)) return `${modules} is a link to another checkout's install, which has that checkout's dependencies. ${FIX}`
  if (!existsSync(modules)) return `${root} has no node_modules: a git worktree starts without one. ${FIX}`
  const manifest = readJson(path.join(root, 'package.json'))
  const locked = new Map([...readFileSync(path.join(root, 'bun.lock'), 'utf8').matchAll(LOCKED)].map(([, name, version]) => [name, version]))
  const behind = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter((name) => {
    const installed = path.join(modules, name, 'package.json')
    return !existsSync(installed) || (locked.has(name) && readJson(installed).version.replace(/^v/, '') !== locked.get(name))
  })
  if (behind.length > 0) return `${modules} is behind bun.lock (${behind.slice(0, 5).join(', ')}${behind.length > 5 ? ', …' : ''}). ${FIX}`
  return null
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problem = installProblem(path.resolve(process.argv[2] ?? path.join(path.dirname(process.argv[1]), '..')))
  if (problem) {
    console.error(`check-install: ${problem}`)
    process.exit(1)
  }
}
