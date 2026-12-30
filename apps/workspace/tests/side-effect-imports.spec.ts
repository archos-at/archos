// @vitest-environment node
// @disk-inputs: app/**, bff/**, i18n/**, shared/**, ui/**, package.json
import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileMatches, importsOf, parseSource, productionSources } from '@/test-utils/source-ast'

const ROOT = join(__dirname, '..')
const { sideEffects } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { sideEffects: string[] }
const patterns = sideEffects.map((pattern) => pattern.replace(/^\.\//, ''))

const BARE_IMPORT = /^import\s+['"](?:\.|@\/)/m
const kept = (module: string): boolean =>
  patterns.some((pattern) => ['', '.ts', '.tsx'].some((extension) => posix.matchesGlob(module + extension, pattern)))

const imported = (file: string, specifier: string): string =>
  specifier.startsWith('@/') ? specifier.slice(2) : posix.join(posix.dirname(file), specifier)

describe('a module imported only for what it does', () => {
  it('is listed in the sideEffects of package.json, or the bundler leaves it out', () => {
    const files = productionSources(ROOT, ['app', 'bff', 'i18n', 'shared', 'ui']).filter((file) => fileMatches(join(ROOT, file), BARE_IMPORT))
    const bare = files.flatMap((file) =>
      importsOf(parseSource(file, ROOT))
        .filter((edge) => !edge.typeOnly && edge.names.length === 0 && /^(\.|@\/)/.test(edge.specifier) && edge.node.getText().startsWith('import '))
        .map((edge) => imported(file, edge.specifier))
    )
    expect(bare).toContain('ui/features/diagrams/sketch/excalidraw-assets')
    expect(bare.filter((module) => !kept(module))).toEqual([])
  })
})
