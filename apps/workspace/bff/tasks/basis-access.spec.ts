/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({ findSubjectDocumentPlaces: vi.fn() }))
vi.mock('./grounding-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./grounding-store')>()),
  readableDocuments: vi.fn(),
}))
vi.mock('@/lib/authz/folder-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/folder-access')>()),
  clearanceOf: vi.fn(),
  loadCustomFolderTree: vi.fn(),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { clearanceOf, loadCustomFolderTree } from '@/lib/authz/folder-access'
import { readableBasis, runBasisReader, sessionBasisReader, withKeptHidden } from './basis-access'
import type { TaskGrounding } from './grounding'
import { readableDocuments, type ReadableDocument } from './grounding-store'
import { findSubjectDocumentPlaces } from './repository'

const PROJECT = 'project-1'
const FEES = 'folder-fees'
const session = { userId: 'user_1', organizationId: 'org_1' } as AuthorizedSession
const reader = () => sessionBasisReader(session, PROJECT)

const stored: Record<string, Partial<ReadableDocument>> = {
  root: { folderId: null },
  open: { folderId: 'folder-open' },
  fees: { folderId: FEES },
  elsewhere: { projectId: 'project-2' },
  shelf: { projectId: null, scope: 'office_shelf' },
}
const basis = (...ids: string[]): TaskGrounding => ({
  documents: ids.map((id) => ({ documentId: id, name: `${id}.pdf` })),
  guidelines: [],
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(readableDocuments).mockImplementation(async (_organizationId, _reader, ids) =>
    new Map(
      ids.filter((id) => id in stored).map((id) => [
        id,
        { documentId: id, name: `${id}.pdf`, scope: 'project', projectId: PROJECT, folderId: null, current: null, ...stored[id] },
      ]),
    ),
  )
  vi.mocked(loadCustomFolderTree).mockResolvedValue([
    { id: 'folder-open', parentId: null, accessMode: 'inherit', everyoneReads: false },
    { id: FEES, parentId: null, accessMode: 'custom', everyoneReads: false },
  ])
  vi.mocked(clearanceOf).mockResolvedValue({ levels: {}, seesEverything: false })
  vi.mocked(findSubjectDocumentPlaces).mockImplementation(async (_organizationId, ids) =>
    new Map(ids.filter((id) => id !== 'gone').map((id) => [id, { projectId: PROJECT, folderId: null }])),
  )
})

describe('readableBasis', () => {
  it('leaves out a file in a folder the reader may not read, and one of another project', async () => {
    const readable = await readableBasis(reader(), [basis('root', 'open', 'fees', 'elsewhere', 'shelf')])
    expect([...readable.keys()]).toEqual(['root', 'open', 'shelf'])
  })

  it('keeps the file for a reader whose folder role reads the folder', async () => {
    vi.mocked(clearanceOf).mockResolvedValue({ levels: { [FEES]: 'read' }, seesEverything: false })
    expect((await readableBasis(reader(), [basis('fees')])).has('fees')).toBe(true)
  })
})

describe('what a run may read', () => {
  it('leaves out a file not every member may read, whatever its requester is cleared for: everyone reads the result', async () => {
    vi.mocked(clearanceOf).mockResolvedValue({ levels: { [FEES]: 'read' }, seesEverything: true })
    const readable = await readableBasis(runBasisReader('org_1', 'user_1', PROJECT), [basis('root', 'open', 'fees', 'shelf')])
    expect([...readable.keys()]).toEqual(['root', 'open', 'shelf'])
  })
})

describe('withKeptHidden', () => {
  it('keeps what the editor cannot see and lets go of what they took out', async () => {
    const kept = await withKeptHidden(reader(), basis('root'), basis('root', 'open', 'fees'))
    expect(kept?.documents.map((doc) => doc.documentId)).toEqual(['root', 'fees'])
  })

  it('keeps it when the editor clears the basis, and drops a file that no longer exists', async () => {
    const kept = await withKeptHidden(reader(), null, basis('fees', 'gone'))
    expect(kept?.documents.map((doc) => doc.documentId)).toEqual(['fees'])
    expect(await withKeptHidden(reader(), null, basis('root', 'gone'))).toBeNull()
  })
})
