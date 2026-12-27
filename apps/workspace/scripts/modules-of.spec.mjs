// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { modulesOf } from './modules-of.mjs'

const input = (...imports) => ({ imports: imports.map((path) => ({ path, kind: 'import-statement' })) })

describe('modulesOf', () => {
  it('follows imports to the end, through a circle, and names files from the repository root', () => {
    const inputs = {
      'bff/a.spec.ts': input('bff/a.ts'),
      'bff/a.ts': input('bff/b.ts', '../../contracts/kinds.json'),
      'bff/b.ts': input('bff/a.ts'),
      '../../contracts/kinds.json': input(),
      'bff/unrelated.ts': input(),
    }
    expect(modulesOf('bff/a.spec.ts', inputs)).toEqual([
      'apps/workspace/bff/a.spec.ts',
      'apps/workspace/bff/a.ts',
      'apps/workspace/bff/b.ts',
      'contracts/kinds.json',
    ])
  })

  it('leaves out an installed package', () => {
    const inputs = { 'bff/a.spec.ts': { imports: [{ path: 'zod', kind: 'import-statement', external: true }] } }
    expect(modulesOf('bff/a.spec.ts', inputs)).toEqual(['apps/workspace/bff/a.spec.ts'])
  })
})
