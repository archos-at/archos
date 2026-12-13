/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/client', () => ({ files: { states: vi.fn() } }))
vi.mock('./facets-projector', () => ({ projectReadings: vi.fn().mockResolvedValue(1) }))
vi.mock('./facets-repository', () => ({ markShelvesStale: vi.fn().mockResolvedValue(undefined) }))

import { files } from '@/lib/files/client'
import { documentFacts, filesDocument, learned, searchable } from '@/lib/files/files-document.fixtures'
import { projectReadings } from './facets-projector'
import { markShelvesStale } from './facets-repository'
import { projectDocuments, refreshSearchRows } from './refresh-rows'

const PROJECT = '11111111-1111-4111-8111-111111111111'
const doc = (id: string, overrides: Partial<{ projectId: string | null; scope: string }> = {}) => ({
  id,
  filename: `${id}.pdf`,
  collectionName: 'proj_a',
  authoredBy: 'user' as const,
  authoredByProducer: null,
  publishedVersionId: null,
  projectId: PROJECT,
  scope: 'project',
  ownerUserId: null,
  ...overrides,
})

beforeEach(() => vi.clearAllMocks())

describe('projectDocuments', () => {
  it('writes the rows of the documents the file service has made searchable, with what it learned', async () => {
    vi.mocked(files.states).mockResolvedValue([
      filesDocument('read', searchable({ learned: learned(documentFacts('Ein Gutachten', 'Gutachten', ['Brandschutz'])) })),
      filesDocument('waiting', { state: 'queued' }),
      filesDocument('stored', searchable(), { wanted: 'kept' }),
    ])

    await projectDocuments('org-1', [doc('read'), doc('waiting'), doc('stored')])

    expect(files.states).toHaveBeenCalledWith('org-1', ['read', 'waiting', 'stored'])
    expect(projectReadings).toHaveBeenCalledWith('org-1', [
      {
        documentId: 'read',
        metadata: expect.objectContaining({ summary: 'Ein Gutachten', tags: ['Gutachten'], topics: ['Brandschutz'], pageCount: 2 }),
        superseded: false,
      },
    ])
  })

  it('throws when the file service cannot be asked, so nothing is written as if nothing were known', async () => {
    vi.mocked(files.states).mockRejectedValue(new Error('file service unreachable'))

    await expect(projectDocuments('org-1', [doc('a')])).rejects.toThrow(/unreachable/)
    expect(projectReadings).not.toHaveBeenCalled()
  })
})

describe('refreshSearchRows', () => {
  it('never fails the edit: a state that could not be read marks the shelves stale for the next search', async () => {
    vi.mocked(files.states).mockRejectedValue(new Error('file service unreachable'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await expect(
      refreshSearchRows('org-1', [doc('a'), doc('b'), doc('c', { projectId: null, scope: 'office_shelf' })])
    ).resolves.toBeUndefined()

    expect(markShelvesStale).toHaveBeenCalledWith('org-1', [{ kind: 'project', projectId: PROJECT }, { kind: 'office_shelf' }])
    warn.mockRestore()
  })

  it('never fails the edit even when marking the shelves stale fails too', async () => {
    vi.mocked(projectReadings).mockRejectedValueOnce(new Error('db down'))
    vi.mocked(files.states).mockResolvedValue([])
    vi.mocked(markShelvesStale).mockRejectedValueOnce(new Error('db down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await expect(refreshSearchRows('org-1', [doc('a')])).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})
