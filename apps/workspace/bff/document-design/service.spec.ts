// @disk-inputs: bff/document-design/__fixtures__/**, bff/document-design/__fixtures__/default/**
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
import type { DesignSystemRow } from '@/lib/db/schema/design-systems'
import { findDesignSystemRow, listDesignSystemFiles } from './repository'
import { platformDesignSystem } from './resolve'
import { designSystemFile, getDesignSystem } from './service'

const SESSION = { userId: 'user-1', organizationId: 'org-1' } as AuthorizedSession

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getDesignSystem', () => {
  it('lists only the faces the manifest lets a file embed, and inlines only small compiled files', async () => {
    const { designSystem } = await getDesignSystem(SESSION, 'platform-default')

    expect(designSystem).toMatchObject({ id: 'platform-default', scope: 'platform', locale: 'de-AT', readme: expect.any(String) })
    expect(designSystem.files.map((file) => file.path)).toEqual([
      'README.md',
      'build/typst.typ',
      'design.json',
      'fonts/Fixture-Regular.ttf',
      'manifest.json',
    ])
    expect(designSystem.files.filter((file) => file.text !== undefined).map((file) => file.path)).toEqual(['build/typst.typ'])
    expect(designSystem.files.every((file) => /^[0-9a-f]{64}$/.test(file.sha256))).toBe(true)
  })
})

describe('designSystemFile', () => {
  it('answers an embeddable face’s bytes and refuses a face its licence keeps out of files', async () => {
    const font = await designSystemFile(SESSION, 'platform-default', 'fonts/Fixture-Regular.ttf')
    expect(font.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(font.headers.get('Content-Disposition')).toContain('filename="Fixture-Regular.ttf"')

    await expect(designSystemFile(SESSION, 'platform-default', 'fonts/Office-Named.otf')).rejects.toThrow(/embed/)
    await expect(designSystemFile(SESSION, 'platform-default', 'fonts/Unlisted.ttf')).rejects.toThrow(/embed/)
  })

  it('answers a file whose name has more than Latin letters in it', async () => {
    const { files } = await platformDesignSystem()
    const row = { id: 'b2c3d4e5-0000-4000-8000-000000000001', organizationId: 'org-1', projectId: null, readme: '', design: JSON.parse(Buffer.from(files.get('design.json')!).toString('utf8')) }
    vi.mocked(findDesignSystemRow).mockResolvedValueOnce(row as DesignSystemRow)
    vi.mocked(listDesignSystemFiles).mockResolvedValueOnce(new Map([...files, ['assets/Logo – neu.svg', new TextEncoder().encode('<svg/>')]]))

    const logo = await designSystemFile(SESSION, row.id, 'assets/Logo – neu.svg')

    expect(logo.headers.get('Content-Disposition')).toContain("filename*=UTF-8''Logo%20%E2%80%93%20neu.svg")
    expect(await logo.text()).toBe('<svg/>')
  })

  it('answers no system for an id this office has none of', async () => {
    await expect(getDesignSystem(SESSION, 'b2c3d4e5-0000-4000-8000-000000000000')).rejects.toThrow(/design-system-get `view: resolved`/)
  })
})
