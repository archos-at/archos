// @vitest-environment node
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { globMatcher, uncovered, walkedFrom } from '../config/test-runner/disk-inputs'
import { declaredIn, globsFor, nextDeclaration, topFolders, withDeclaration } from './declare-disk-inputs.mjs'

describe('declare-disk-inputs', () => {
  it('declares a read directory as everything below it, and the loose files as themselves', () => {
    const reads = ['app', 'app/api/route.ts', 'app/x', 'migrations/0001.sql', 'src/a/__snapshots__/s.snap']
    const directories = new Set(['app', 'app/x'])

    expect(globsFor(reads, (read) => directories.has(read))).toEqual(['app/**', 'migrations/0001.sql'])
  })

  it('declares a spec that read the tree itself as everything', () => {
    expect(globsFor(['.', 'app/route.ts'], () => true)).toEqual(['**'])
  })

  it('writes exactly one declaration, below an environment pragma', () => {
    const source = '// @vitest-environment node\n// @disk-inputs: old\nimport x from "y"\n'

    expect(withDeclaration(source, ['a/**', 'b.ts'])).toBe(
      '// @vitest-environment node\n// @disk-inputs: a/**, b.ts\nimport x from "y"\n',
    )
  })

  it('keeps what a spec declared, since a computed require or import.meta.glob never reaches the record', () => {
    const source = '// @disk-inputs: shared/cards/*.json, ../../contracts/wire/v2/**\nimport x from "y"\n'

    expect(declaredIn(source)).toEqual(['shared/cards/*.json', '../../contracts/wire/v2/**'])
    expect(declaredIn('import x from "y"\n')).toEqual([])
    expect(nextDeclaration(source, ['app/route.ts'], () => false)).toEqual([
      '../../contracts/wire/v2/**',
      'app/route.ts',
      'shared/cards/*.json',
    ])
  })

  it('declares a spec reading more than sixty paths by the top folders it reads them in', () => {
    const reads = Array.from({ length: 61 }, (_, at) => `../../contracts/wire/v2/case-${at}.json`)

    expect(nextDeclaration('', [...reads, 'migrations/0001.sql'], () => false)).toEqual([
      '../../contracts/**',
      'migrations/**',
    ])
    expect(topFolders(['package.json', 'ui/a/b.ts', '../../ci/x.json'])).toEqual([
      '../../ci/**',
      'package.json',
      'ui/**',
    ])
  })
})

describe('the disk-inputs check', () => {
  it('lets ** cross directories, dot-directories included, and * stay in one', () => {
    expect(globMatcher('src/**')('src/app/.well-known/route.ts')).toBe(true)
    expect(globMatcher('src/*.ts')('src/a/b.ts')).toBe(false)
    expect(globMatcher('app/(shell)/**')('app/(shell)/x.tsx')).toBe(true)
    expect(globMatcher('../../contracts/wire/v2/**')('../../contracts/wire/v2/turn.json')).toBe(true)
    expect(globMatcher('app/api/v1/[...path]/route.ts')('app/api/v1/[...path]/route.ts')).toBe(true)
    expect(globMatcher('app/api/v1/[...path]/route.ts')('app/api/v1/p/route.ts')).toBe(false)
    expect(globMatcher('migrations/*.sql')('migrations/0001_init.sql')).toBe(true)
    expect(globMatcher('src/**/route.ts')('src/route.ts')).toBe(true)
  })

  it('counts a glob as a read of the directory it walks from, resolved against its cwd', () => {
    expect(walkedFrom('app/**/route.ts', undefined)).toEqual(['app'])
    expect(walkedFrom(['ui/*.ts', '**/*.{spec,test}.ts'], {})).toEqual(['ui', '.'])
    expect(walkedFrom('**/*.ts', { cwd: path.join(process.cwd(), 'bff') })).toEqual(['bff'])
    expect(walkedFrom('**/*.{spec,test}.ts', { cwd: '/tmp' })).toEqual([])
  })

  it('names every read outside the declaration, and counts a directory read covered by a glob inside it', () => {
    expect(uncovered(['src/a.ts', 'app', 'docs/x.md'], ['src/a.ts', 'app/**'])).toEqual(['docs/x.md'])
  })

  it('counts the directories a wildcard reaches its files through, and nothing beside them', () => {
    const reads = ['backfills', 'backfills/a', 'backfills/a/up.sql', 'backfills/a/notes.md', 'migrations']
    expect(uncovered(reads, ['backfills/*/*.sql'])).toEqual(['backfills/a/notes.md', 'migrations'])
  })

  it('stops the directories a glob reaches through at its first **, which would cover any read below', () => {
    expect(uncovered(['app', 'app/x/helpers.ts'], ['app/**/loading.tsx'])).toEqual(['app/x/helpers.ts'])
    expect(uncovered(['ui/a.ts'], ['**/shared/cards/generated.ts'])).toEqual(['ui/a.ts'])
  })
})
