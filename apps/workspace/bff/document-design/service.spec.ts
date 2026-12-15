// @disk-inputs: bff/document-design/__fixtures__/**
/**
 * @vitest-environment node
 */

import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/document-design/platform-default', () => ({
  PLATFORM_DEFAULT_DIR: join(process.cwd(), 'bff', 'document-design', '__fixtures__', 'default'),
}))
vi.mock('@/lib/document-design/repository', () => ({
  findScopedDesignSystemRow: vi.fn(async () => null),
  findDesignSystemRow: vi.fn(async () => null),
  listDesignSystemFiles: vi.fn(async () => new Map()),
}))
vi.mock('@/lib/organizations/repository', () => ({ findOrganization: vi.fn(async () => null) }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { designSystemFile, getDesignSystem } from './service'

const SESSION = { userId: 'user-1', organizationId: 'org-1' } as AuthorizedSession

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getDesignSystem', () => {
  it('lists only the faces the manifest lets a file embed, and inlines only small compiled files', async () => {
    const { designSystem } = await getDesignSystem(SESSION, 'platform-default')

    expect(designSystem).toMatchObject({
      id: 'platform-default',
      scope: 'platform',
      locale: 'de-AT',
      readme: expect.any(String),
    })
    expect(designSystem.files.map((file) => file.path)).toEqual([
      'README.md',
      'build/typst.typ',
      'design.json',
      'fonts/Fixture-Regular.ttf',
      'manifest.json',
    ])
    expect(
      designSystem.files.filter((file) => file.text !== undefined).map((file) => file.path)
    ).toEqual(['build/typst.typ'])
    expect(designSystem.files.every((file) => /^[0-9a-f]{64}$/.test(file.sha256))).toBe(true)
  })
})

describe('designSystemFile', () => {
  it('answers an embeddable face’s bytes and refuses a face its licence keeps out of files', async () => {
    const font = await designSystemFile(SESSION, 'platform-default', 'fonts/Fixture-Regular.ttf')
    expect(font.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(font.headers.get('Content-Disposition')).toBe(
      'attachment; filename="Fixture-Regular.ttf"'
    )

    await expect(
      designSystemFile(SESSION, 'platform-default', 'fonts/Office-Named.otf')
    ).rejects.toThrow(/embed/)
    await expect(
      designSystemFile(SESSION, 'platform-default', 'fonts/Unlisted.ttf')
    ).rejects.toThrow(/embed/)
  })

  it('answers no system for an id this office has none of', async () => {
    await expect(getDesignSystem(SESSION, 'b2c3d4e5-0000-4000-8000-000000000000')).rejects.toThrow(
      /design-system-resolve/
    )
  })
})
