/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ getHiddenFolderIds: vi.fn(async () => ['hidden-1']) }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({
  shelfReaderFor: vi.fn(async () => ({ kind: 'member', userId: 'user-1' })),
}))
vi.mock('./shelf-folders', () => ({
  listShelfFolders: vi.fn(async () => [
    { id: 'folder-plans', path: 'Pläne' },
    { id: 'folder-standards', path: 'Grundlagen des Büros' },
    { id: 'folder-fire', path: 'Grundlagen des Büros/Brandschutz' },
  ]),
}))
vi.mock('./older-documents', () => ({ olderDocumentIds: vi.fn(async () => ['older-1']) }))
vi.mock('./repository', () => ({
  summarizeShelfFolders: vi.fn(async () => [
    { folderId: null, total: 2, readable: 1, reading: 0, failed: 1, held: 0, unindexed: 0, latest: '2026-10-01T00:00:00.000Z' },
  ]),
  listShelfFailedDocuments: vi.fn(async () => ({ failed: [{ id: 'doc-1', folderId: null }], failedTruncated: false })),
}))

import { ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { olderDocumentIds } from './older-documents'
import { listShelfFailedDocuments, summarizeShelfFolders } from './repository'
import { summarizeOfficeShelfDocuments, summarizeProjectDocuments } from './shelf-summary'

const session = { userId: 'user-1', organizationId: 'org-1' } as AuthorizedSession

beforeEach(() => {
  vi.clearAllMocks()
})

describe('summarizeProjectDocuments', () => {
  it('asks the listing gate first, and counts nothing for a reader it refuses', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new ForbiddenError())
    await expect(summarizeProjectDocuments(session, 'proj-1')).rejects.toBeInstanceOf(ForbiddenError)
    expect(summarizeShelfFolders).not.toHaveBeenCalled()
    expect(listShelfFailedDocuments).not.toHaveBeenCalled()
  })

  it("counts the project's shelf for this reader, without its hidden folders, with the listing's filters", async () => {
    const summary = await summarizeProjectDocuments(session, 'proj-1', { authoredBy: 'agent', includeArchived: true })

    expect(requireProjectAccess).toHaveBeenCalledWith(session, 'proj-1', 'project:view')
    expect(shelfReaderFor).toHaveBeenCalledWith(session, { scope: 'project', projectId: 'proj-1' })
    const filters = {
      hiddenFolderIds: ['hidden-1'],
      reader: { kind: 'member', userId: 'user-1' },
      authoredBy: 'agent',
      includeArchived: true,
    }
    expect(summarizeShelfFolders).toHaveBeenCalledWith({ kind: 'project', projectId: 'proj-1' }, 'org-1', filters, ['older-1'])
    expect(listShelfFailedDocuments).toHaveBeenCalledWith({ kind: 'project', projectId: 'proj-1' }, 'org-1', filters, ['older-1'])
    expect(summary).toEqual({
      folders: [
        { folderId: null, total: 2, readable: 1, reading: 0, failed: 1, held: 0, unindexed: 0, latest: '2026-10-01T00:00:00.000Z' },
      ],
      failed: [{ id: 'doc-1', folderId: null }],
      failedTruncated: false,
    })
  })
})

describe('versions the file list hides', () => {
  it('are left out of every count, unless the reader shows them', async () => {
    await summarizeProjectDocuments(session, 'proj-1', { includeOlder: true })
    expect(olderDocumentIds).not.toHaveBeenCalled()
    expect(vi.mocked(summarizeShelfFolders).mock.lastCall?.at(-1)).toEqual([])
    await summarizeProjectDocuments(session, 'proj-1')
    expect(vi.mocked(summarizeShelfFolders).mock.lastCall?.at(-1)).toEqual(['older-1'])
  })
})

describe('summarizeOfficeShelfDocuments', () => {
  it("counts the organization's Archiv for this reader", async () => {
    await summarizeOfficeShelfDocuments(session)

    expect(requireProjectAccess).not.toHaveBeenCalled()
    expect(shelfReaderFor).toHaveBeenCalledWith(session, { scope: 'office_shelf', projectId: null })
    expect(summarizeShelfFolders).toHaveBeenCalledWith({ kind: 'office_shelf' }, 'org-1', {
      hiddenFolderIds: [],
      reader: { kind: 'member', userId: 'user-1' },
      authoredBy: undefined,
      includeArchived: undefined,
    }, ['older-1'])
  })
})

describe('summarizeOfficeShelfDocuments once the office keeps its own standards (office-standards on)', () => {
  beforeEach(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
  afterEach(() => vi.unstubAllEnvs())

  it('counts, and offers to read again, only the Ordner, never a document under the standards tree', async () => {
    await summarizeOfficeShelfDocuments({ ...session, featureFlags: ['office-standards'] })

    const filters = expect.objectContaining({ hiddenFolderIds: ['folder-standards', 'folder-fire'] })
    expect(summarizeShelfFolders).toHaveBeenCalledWith({ kind: 'office_shelf' }, 'org-1', filters, ['older-1'])
    expect(listShelfFailedDocuments).toHaveBeenCalledWith({ kind: 'office_shelf' }, 'org-1', filters, ['older-1'])
  })
})
