/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/documents/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/documents/repository')>()),
  findDocumentTenancy: vi.fn(),
}))
vi.mock('@/lib/authz/folder-access', () => ({
  clearanceOf: vi.fn(),
  requireFolderWrite: vi.fn(),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { requireFolderWrite } from '@/lib/authz/folder-access'
import { findDocumentTenancy } from '@/lib/documents/repository'
import { SHAREABLE_RESOURCE_TYPES } from '@/lib/db/schema/resource-shares'
import { SHAREABLE_REGISTRY, describeResource } from './registry'

const session = { userId: 'user_me', organizationId: 'org_1' } as unknown as AuthorizedSession

describe('SHAREABLE_REGISTRY', () => {
  it('registers every shareable type', () => {
    expect(Object.keys(SHAREABLE_REGISTRY).sort()).toEqual([...SHAREABLE_RESOURCE_TYPES].sort())
  })

  it('reads declared descriptor fields instead of leaving them unread', () => {
    const document = describeResource('document')
    expect(document.defaultVisibility).toBe('project')
    expect(document.supportsMentions).toBe(false)
    expect(document.labelKey).toBe('document')
    expect(document.deepLink('doc-1', { projectId: 'p1' })).toBe('/app/projects/p1/files?doc=doc-1')
  })
})

describe('a document deep link to a mark', () => {
  const link = describeResource('document').deepLink

  it('opens the Prüfansicht at the mark in the project, with the params the preview pane answers', () => {
    expect(link('doc-1', { projectId: 'p1', markId: 'ann-1' })).toBe(
      '/app/projects/p1/files?doc=doc-1&review=1&mark=ann-1',
    )
  })

  it('opens a new Fassung with its change list, and a mark ahead of the list', () => {
    expect(link('doc-1', { projectId: 'p1', changes: true })).toBe('/app/projects/p1/files?doc=doc-1&review=1&changes=1')
    expect(link('doc-1', { projectId: 'p1', markId: 'ann-1', changes: true })).toBe(
      '/app/projects/p1/files?doc=doc-1&review=1&mark=ann-1',
    )
  })

  it('opens a document where it says a passage', () => {
    expect(link('doc-1', { projectId: 'p1', passage: 'Türen & Tore: @Anna' })).toBe(
      '/app/projects/p1/files?doc=doc-1&highlight=T%C3%BCren%20%26%20Tore%3A%20%40Anna',
    )
    expect(link('doc-1', { passage: 'Lift' })).toBe('/app/office-shelf?doc=doc-1&highlight=Lift')
  })

  it('opens a Meine Ablage document on Meine Ablage', () => {
    expect(link('doc-1', { collectionName: 'personal_org_1__user_1', markId: 'ann-1' })).toBe(
      '/app/personal-shelf?doc=doc-1&review=1&mark=ann-1',
    )
  })

  it('does the same for a Bürobibliothek document', () => {
    expect(link('doc-1', { markId: 'ann-1' })).toBe('/app/office-shelf?doc=doc-1&review=1&mark=ann-1')
  })
})

describe('a document is changed by writing in its folder (ADR-0088)', () => {
  const tenancy = (folderId: string | null, projectId: string | null = 'proj_1') =>
    ({ organizationId: 'org_1', projectId, folderId, visibility: 'project', createdBy: 'u', filename: 'a.pdf', displayName: null }) as never

  beforeEach(() => vi.clearAllMocks())

  it('asks requireFolderWrite for the folder the document is filed in', async () => {
    vi.mocked(findDocumentTenancy).mockResolvedValue(tenancy('folder_vertraege'))

    await describeResource('document').requireWriteAccess?.(session, 'doc_1')

    expect(requireFolderWrite).toHaveBeenCalledWith(session, 'proj_1', ['folder_vertraege'])
  })

  it('asks for the project root when the document is unfiled, and for nothing outside a project', async () => {
    vi.mocked(findDocumentTenancy).mockResolvedValue(tenancy(null))
    await describeResource('document').requireWriteAccess?.(session, 'doc_1')
    expect(requireFolderWrite).toHaveBeenCalledWith(session, 'proj_1', [null])

    vi.mocked(requireFolderWrite).mockClear()
    vi.mocked(findDocumentTenancy).mockResolvedValue(tenancy(null, null))
    await describeResource('document').requireWriteAccess?.(session, 'doc_1')
    expect(requireFolderWrite).not.toHaveBeenCalled()
  })
})
