// @disk-inputs: bff/document-design/__fixtures__/**
/**
 * @vitest-environment node
 */

import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/document-design/platform-default', () => ({
  PLATFORM_DEFAULT_DIR: join(process.cwd(), 'bff', 'document-design', '__fixtures__', 'default'),
}))
vi.mock('@/lib/document-design/repository', () => ({
  findScopedDesignSystemRow: vi.fn(async () => null),
  findDesignSystemRow: vi.fn(async () => null),
  listDesignSystemFiles: vi.fn(async () => new Map()),
}))
vi.mock('@/lib/organizations/repository', () => ({ findOrganization: vi.fn(async () => null) }))

import type { DesignFolder } from './folder'
import { resolveDesignSystem, type DesignSystemLookup } from './resolve'

const SCOPE = { organizationId: 'org_1', projectId: 'project_1' }

function office(name: string, scope: string): DesignFolder {
  const manifest = { name, scope, revision: 'a'.repeat(64), fonts: [] }
  return {
    id: `${scope}-1`,
    manifest,
    files: new Map([['manifest.json', Buffer.from(JSON.stringify(manifest))]]),
  }
}

describe('resolveDesignSystem', () => {
  it('answers the platform default when no narrower scope has one', async () => {
    expect(await resolveDesignSystem(SCOPE)).toMatchObject({
      name: 'fixture default',
      scope: 'platform',
    })
  })

  it('takes the narrowest scope that has one, whole, and asks no wider scope', async () => {
    const organization = vi.fn<DesignSystemLookup>(async () => office('office', 'organization'))
    const project = vi.fn<DesignSystemLookup>(async () => office('competition', 'project'))

    const served = await resolveDesignSystem(SCOPE, [project, organization])

    expect(served).toMatchObject({ name: 'competition', scope: 'project' })
    expect(served.files.map((file) => file.path)).toEqual(['manifest.json'])
    expect(project).toHaveBeenCalledWith(SCOPE)
    expect(organization).not.toHaveBeenCalled()
  })

  it('passes a scope without one on to the next', async () => {
    const served = await resolveDesignSystem(SCOPE, [
      async () => null,
      async () => office('office', 'organization'),
    ])
    expect(served).toMatchObject({ name: 'office', scope: 'organization' })
  })
})
