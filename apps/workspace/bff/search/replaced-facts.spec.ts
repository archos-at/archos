// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/folder-access', () => ({ getRestrictedFolderIds: vi.fn() }))
vi.mock('@/lib/base-knowledge/text-guard', () => ({ heldAmong: vi.fn() }))
vi.mock('@/lib/files/client', () => ({ files: { states: vi.fn() } }))
vi.mock('./facets-repository', () => ({ listReplacedDocuments: vi.fn() }))

import { getRestrictedFolderIds } from '@/lib/authz/folder-access'
import { heldAmong } from '@/lib/base-knowledge/text-guard'
import { files } from '@/lib/files/client'
import { documentFacts, filesDocument, learned, searchable } from '@/lib/files/files-document.fixtures'
import { listReplacedDocuments, type ReplacedDocument } from './facets-repository'
import { replacedFactsOf } from './replaced-facts'

const units = (value: string) => ({ key: 'units' as const, value, unit: null, page: 1, quote: `${value} Wohnungen` })
const read = (id: string, value: string) => filesDocument(id, searchable({ learned: learned({ ...documentFacts('Ein Plan', 'Grundriss'), facts: [units(value)] }) }))
const replaced = (id: string, by: string, folderId: string | null = null, newerFolderId: string | null = null): ReplacedDocument => ({
  id,
  projectId: 'project-1',
  folderId,
  replacedBy: { id: by, folderId: newerFolderId },
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(heldAmong).mockResolvedValue(new Set())
  vi.mocked(getRestrictedFolderIds).mockResolvedValue(['restricted'])
  vi.mocked(files.states).mockImplementation(async (_org, ids) => ids.map((id) => read(id, '12')))
})

describe('the facts of the document another one replaces', () => {
  it('are the ones the file service read in it, by the document that replaces it', async () => {
    vi.mocked(listReplacedDocuments).mockResolvedValue([replaced('older', 'newer')])
    expect(await replacedFactsOf('org-1', ['newer', 'other'])).toEqual(new Map([['newer', [units('12')]]]))
    expect(listReplacedDocuments).toHaveBeenCalledWith('org-1', ['newer', 'other'])
    expect(files.states).toHaveBeenCalledWith('org-1', ['older'])
  })

  it('stay unsaid when its folder is restricted and the newer document lies outside it', async () => {
    vi.mocked(listReplacedDocuments).mockResolvedValue([
      replaced('hidden', 'newer-1', 'restricted', null),
      replaced('beside', 'newer-2', 'restricted', 'restricted'),
      replaced('archived', 'newer-3', 'archive', null),
    ])
    expect([...(await replacedFactsOf('org-1', ['newer-1', 'newer-2', 'newer-3'])).keys()]).toEqual(['newer-2', 'newer-3'])
    expect(files.states).toHaveBeenCalledWith('org-1', ['beside', 'archived'])
  })

  it('stay unsaid when its text is held', async () => {
    vi.mocked(listReplacedDocuments).mockResolvedValue([replaced('older', 'newer')])
    vi.mocked(heldAmong).mockResolvedValue(new Set(['older']))
    expect(await replacedFactsOf('org-1', ['newer'])).toEqual(new Map())
    expect(files.states).not.toHaveBeenCalled()
  })

  it('are none while the service is still reading it', async () => {
    vi.mocked(listReplacedDocuments).mockResolvedValue([replaced('older', 'newer')])
    vi.mocked(files.states).mockResolvedValue([filesDocument('older', { state: 'reading' })])
    expect(await replacedFactsOf('org-1', ['newer'])).toEqual(new Map([['newer', []]]))
  })
})
