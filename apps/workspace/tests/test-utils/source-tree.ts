import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

export const SOURCE_DIRS = ['app', 'bff', 'ui', 'i18n', 'shared', 'types', 'utils'] as const

export function sourceRoots(root: string = process.cwd(), under: readonly string[] = SOURCE_DIRS): string[] {
  return under.map((dir) => srcPath(dir, root))
}

const MOVED: Record<string, string> = {
  lib: 'bff',
  features: 'ui/features',
  components: 'ui/components',
  hooks: 'ui/hooks',
  styles: 'ui/styles',
  adapters: 'ui/adapters',
  'test-utils': 'tests/test-utils',
  mocks: 'tests/mocks',
}

export function srcPath(key: string, root: string = process.cwd()): string {
  const [head, ...rest] = key.split('/')
  return join(root, MOVED[head] ?? head, ...rest)
}

export function srcKey(file: string, root: string = process.cwd()): string {
  const path = relative(root, file).replace(/\\/g, '/')
  for (const [key, moved] of Object.entries(MOVED)) {
    if (path === moved || path.startsWith(`${moved}/`)) return `${key}${path.slice(moved.length)}`
  }
  return path
}

export function listedOnce(list: (root: string, under: readonly string[]) => readonly string[]) {
  const known = new Map<string, readonly string[]>()
  return (root: string = process.cwd(), under: readonly string[] = SOURCE_DIRS): string[] => {
    const tree = [root, ...under].join('\n')
    const listed = known.get(tree) ?? list(root, under)
    known.set(tree, listed)
    return [...listed]
  }
}

export const srcEntries = listedOnce((root, under) =>
  sourceRoots(root, under).flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((entry) => !entry.split(/[\\/]/).includes('node_modules'))
      .map((entry) => srcKey(join(dir, entry), root)),
  ),
)

export function srcJoin(...parts: string[]): string {
  return srcPath(parts.join('/'))
}
