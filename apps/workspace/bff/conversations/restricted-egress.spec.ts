/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./personal-use', () => ({ personalUseOf: vi.fn(async () => null) }))
vi.mock('./restricted-use', () => ({ recordedRestrictedFolders: vi.fn(), recordedSourceProjects: vi.fn() }))
vi.mock('@/lib/authz/folder-access-repository', () => ({ listProjectFolderTree: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({ findProjectDocumentsByFilenames: vi.fn() }))

import { ConversationConfinedError } from '@/lib/api/errors'
import type { AccessFolder } from '@/lib/authz/folder-access'
import { listProjectFolderTree } from '@/lib/authz/folder-access-repository'
import { findProjectDocumentsByFilenames, type DocumentListRow } from '@/lib/documents/repository'
import { recordedRestrictedFolders, recordedSourceProjects } from './restricted-use'
import { personalUseOf } from './personal-use'
import { personalShelfCollectionName } from '@/lib/personal-shelf/collection'
import {
  folderRestrictsReading,
  requireMayFileFrom,
  requireMayLeaveConversation,
  requirePlanDocumentsOpen,
  type FilingRelease,
} from './restricted-egress'

const ORG = 'org_1'
const PROJECT = '3f8b0d2e-0000-4000-8000-000000000001'
const COLLECTION = 'proj_3f8b0d2e'
const VERTRAEGE = 'vertraege'
const FEES = 'honorare'
const CONV = 's_conv_1'

const TREE: AccessFolder[] = [
  { id: VERTRAEGE, parentId: null, accessMode: 'custom', everyoneReads: false },
  { id: FEES, parentId: VERTRAEGE, accessMode: 'custom', everyoneReads: false },
  { id: 'open', parentId: null, accessMode: 'inherit', everyoneReads: false },
  { id: 'alt', parentId: null, accessMode: 'custom', everyoneReads: false, deleted: true },
]

const destination = (folderId: string | null) => ({
  organizationId: ORG,
  projectId: PROJECT,
  projectCollection: COLLECTION,
  folderId,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(recordedRestrictedFolders).mockResolvedValue([])
  vi.mocked(recordedSourceProjects).mockResolvedValue([])
  vi.mocked(listProjectFolderTree).mockResolvedValue(TREE)
  vi.mocked(personalUseOf).mockResolvedValue(null)
})

async function refusal(promise: Promise<unknown>): Promise<ConversationConfinedError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught
  )
  expect(error).toBeInstanceOf(ConversationConfinedError)
  return error as ConversationConfinedError
}

describe('a chat that read its owner’s shelf (ADR-0193, rule 4)', () => {
  beforeEach(() => {
    vi.mocked(personalUseOf).mockResolvedValue({ ownerId: 'user_owner', shelf: true, connectors: false })
  })

  it.each(['task', 'profilePatch', 'memory'] as const)('lets nothing leave it as %s', async (action) => {
    const error = await refusal(requireMayLeaveConversation({ conversationId: CONV, locale: 'de' }, ORG, action))
    expect(error.details).toEqual({ action: 'personalShelf' })
    expect(error.message).toContain('Meine Ablage')
  })

  it('files only into its owner’s own shelf, never into a project', async () => {
    const error = await refusal(requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination(VERTRAEGE)))
    expect(error.details).toEqual({ action: 'personalShelf' })
    await expect(
      requireMayFileFrom(
        { conversationId: CONV, locale: 'de' },
        { organizationId: ORG, projectId: null, projectCollection: personalShelfCollectionName(ORG, 'user_owner'), folderId: null },
      ),
    ).resolves.toBeUndefined()
    await refusal(
      requireMayFileFrom(
        { conversationId: CONV, locale: 'de' },
        { organizationId: ORG, projectId: null, projectCollection: personalShelfCollectionName(ORG, 'user_other'), folderId: null },
      ),
    )
  })
})

describe('a chat that read from a connector', () => {
  const origin = { conversationId: CONV, locale: 'de' } as const
  const ownShelf = {
    organizationId: ORG,
    projectId: null,
    projectCollection: personalShelfCollectionName(ORG, 'user_owner'),
    folderId: null,
  }

  beforeEach(() => {
    vi.mocked(personalUseOf).mockResolvedValue({ ownerId: 'user_owner', shelf: false, connectors: true })
  })

  it.each(['task', 'profilePatch', 'memory'] as const)('lets nothing leave it as %s, and says why', async (action) => {
    const error = await refusal(requireMayLeaveConversation(origin, ORG, action))
    expect(error.details).toEqual({ action: 'connector' })
    expect(error.message).toContain('Konnektor')
  })

  it('files into its owner’s own shelf, and into a project only once a person released it', async () => {
    await expect(requireMayFileFrom(origin, ownShelf)).resolves.toBeUndefined()
    expect((await refusal(requireMayFileFrom(origin, destination('open')))).details).toEqual({ action: 'connector' })

    const lift = vi.fn(async () => undefined)
    await requireMayFileFrom({ ...origin, release: { lift } }, destination('open'))
    expect(lift).toHaveBeenCalledWith(CONV, 'de', destination('open'), expect.objectContaining({ action: 'connector' }))
  })

  it('stays shut for a project once it also read the owner’s shelf, released or not', async () => {
    vi.mocked(personalUseOf).mockResolvedValue({ ownerId: 'user_owner', shelf: true, connectors: true })
    const lift = vi.fn(async () => undefined)
    expect((await refusal(requireMayFileFrom({ ...origin, release: { lift } }, destination('open')))).details).toEqual({
      action: 'personalShelf',
    })
    expect(lift).not.toHaveBeenCalled()
  })
})

describe('a chat the caller may not see, someone else’s personal one (0269)', () => {
  beforeEach(() => {
    vi.mocked(personalUseOf).mockResolvedValue({ ownerId: null, shelf: true, connectors: false })
  })

  it('lets nothing leave it and files it nowhere, not even into a personal shelf', async () => {
    expect((await refusal(requireMayLeaveConversation({ conversationId: CONV, locale: 'de' }, ORG, 'memory'))).details).toEqual({
      action: 'personalShelf',
    })
    await refusal(
      requireMayFileFrom(
        { conversationId: CONV, locale: 'de' },
        { organizationId: ORG, projectId: null, projectCollection: personalShelfCollectionName(ORG, 'user_owner'), folderId: null },
      ),
    )
  })
})

describe('requireMayLeaveConversation — runs, tasks and the profile', () => {
  it.each(['task', 'profilePatch'] as const)(
    'refuses %s from a conversation that recorded a restricted folder',
    async (action) => {
      vi.mocked(recordedRestrictedFolders).mockResolvedValue([VERTRAEGE])
      const error = await refusal(requireMayLeaveConversation({ conversationId: CONV, locale: 'de' }, ORG, action))
      expect(error.status).toBe(403)
      expect(error.code).toBe('CONVERSATION_CONFINED')
      expect(error.details).toEqual({ action })
      expect(error.message).toContain('Ordner mit eingeschränktem Zugriff')
      expect(recordedRestrictedFolders).toHaveBeenCalledWith(CONV, ORG)
    }
  )

  it('lets a conversation through that recorded nothing, whatever its socket could search', async () => {
    await expect(
      requireMayLeaveConversation({ conversationId: CONV, locale: 'de' }, ORG, 'task')
    ).resolves.toBeUndefined()
  })

  it('lets a call with no conversation through without reading a record', async () => {
    await expect(requireMayLeaveConversation({ conversationId: null, locale: 'de' }, ORG, 'task')).resolves.toBeUndefined()
    expect(recordedRestrictedFolders).not.toHaveBeenCalled()
  })
})

describe('requireMayFileFrom — only where every reader is cleared for what the conversation drew on', () => {
  beforeEach(() => {
    vi.mocked(recordedRestrictedFolders).mockResolvedValue([VERTRAEGE])
  })

  it('refuses an open folder', async () => {
    const error = await refusal(requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination('open')))
    expect(error.details).toEqual({ action: 'filing' })
  })

  it('refuses a folder that would be created open at the root', async () => {
    await refusal(requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination(null)))
  })

  it('allows the recorded folder itself, and a folder below it: nesting only narrows', async () => {
    await expect(
      requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination(VERTRAEGE))
    ).resolves.toBeUndefined()
    await expect(
      requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination(FEES))
    ).resolves.toBeUndefined()
  })

  it('refuses the parent of a recorded folder: its readers need not be able to read the narrower one', async () => {
    vi.mocked(recordedRestrictedFolders).mockResolvedValue([VERTRAEGE, FEES])
    await refusal(requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination(VERTRAEGE)))
  })

  it('refuses every living folder for content drawn from a deleted folder', async () => {
    vi.mocked(recordedRestrictedFolders).mockResolvedValue(['alt'])
    await refusal(requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination(VERTRAEGE)))
    await refusal(requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination('alt')))
  })

  it('refuses a destination outside every project (the Archiv)', async () => {
    await refusal(
      requireMayFileFrom(
        { conversationId: CONV, locale: 'de' },
        { ...destination('office_shelf'), projectId: null, projectCollection: 'archiv_org_1' }
      )
    )
  })

  it('lets a conversation that recorded nothing file anywhere, without reading the folder tree', async () => {
    vi.mocked(recordedRestrictedFolders).mockResolvedValue([])
    await expect(
      requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination('open'))
    ).resolves.toBeUndefined()
    expect(listProjectFolderTree).not.toHaveBeenCalled()
  })
})

describe('folderRestrictsReading — whether a revision task may quote a draft', () => {
  it('is true for a folder with its own list, and for one below it', async () => {
    await expect(folderRestrictsReading(ORG, PROJECT, VERTRAEGE)).resolves.toBe(true)
    await expect(folderRestrictsReading(ORG, PROJECT, FEES)).resolves.toBe(true)
    expect(listProjectFolderTree).toHaveBeenCalledWith(ORG, PROJECT)
  })

  it('is false for an open folder and for the project root', async () => {
    await expect(folderRestrictsReading(ORG, PROJECT, 'open')).resolves.toBe(false)
    await expect(folderRestrictsReading(ORG, PROJECT, null)).resolves.toBe(false)
  })

  it('is false outside every project, without reading a tree', async () => {
    await expect(folderRestrictsReading(ORG, null, 'open')).resolves.toBe(false)
    expect(listProjectFolderTree).not.toHaveBeenCalled()
  })

  it('treats a folder the tree no longer holds as restricting: the safe direction', async () => {
    await expect(folderRestrictsReading(ORG, PROJECT, 'gone')).resolves.toBe(true)
  })
})

describe('requirePlanDocumentsOpen — a run’s Unterlagen', () => {
  const row = (filename: string, folderId: string | null) =>
    ({ id: `doc-${filename}`, filename, folderId }) as DocumentListRow

  it('refuses a name any row of which sits below a folder not every member reads, a tombstone included', async () => {
    for (const folderId of [VERTRAEGE, FEES, 'alt', 'unknown-folder']) {
      vi.mocked(findProjectDocumentsByFilenames).mockResolvedValue([row('a.pdf', 'open'), row('a.pdf', folderId)])
      const error = await refusal(requirePlanDocumentsOpen(ORG, PROJECT, [{ name: 'a.pdf' }], 'de'))
      expect(error.details).toEqual({ action: 'planDocument' })
    }
  })

  it('passes names that sit in open folders, at the root, or nowhere in the project', async () => {
    vi.mocked(findProjectDocumentsByFilenames).mockResolvedValue([row('a.pdf', 'open'), row('b.pdf', null)])
    await expect(
      requirePlanDocumentsOpen(ORG, PROJECT, [{ name: 'a.pdf' }, { name: 'b.pdf' }, { name: 'c.pdf' }], 'de')
    ).resolves.toBeUndefined()
  })

  it('asks for no document when no folder of the project has its own list', async () => {
    vi.mocked(listProjectFolderTree).mockResolvedValue([{ id: 'open', parentId: null, accessMode: 'inherit', everyoneReads: false }])
    await requirePlanDocumentsOpen(ORG, PROJECT, [{ name: 'a.pdf', shelf: 'project' }], 'de')
    expect(findProjectDocumentsByFilenames).not.toHaveBeenCalled()
  })
})

describe('a conversation that drew on another project (ADR-0094)', () => {
  const origin = { conversationId: CONV, locale: 'de' as const }

  beforeEach(() => {
    vi.mocked(recordedSourceProjects).mockResolvedValue(['project_other'])
  })

  it('refuses every door a whole project reads, with no restricted folder recorded at all', async () => {
    for (const action of ['task', 'profilePatch'] as const) {
      const error = await refusal(requireMayLeaveConversation(origin, ORG, action))
      expect(error.action).toBe(action)
      expect(error.message).toContain('anderes Projekt')
    }
  })

  it('refuses filing anywhere, even into the narrowest folder of this project', async () => {
    expect((await refusal(requireMayFileFrom(origin, destination(FEES)))).action).toBe('filing')
    expect(vi.mocked(listProjectFolderTree)).not.toHaveBeenCalled()
  })

  it('lets a conversation without one through as before', async () => {
    vi.mocked(recordedSourceProjects).mockResolvedValue([])

    await expect(requireMayLeaveConversation(origin, ORG, 'task')).resolves.toBeUndefined()
    await expect(requireMayFileFrom(origin, destination('open'))).resolves.toBeUndefined()
  })
})

describe('a person releases what the sources would keep in (confidential release)', () => {
  const lift = vi.fn<FilingRelease['lift']>()
  const origin = { conversationId: CONV, locale: 'de' as const, release: { lift } }

  beforeEach(() => {
    lift.mockReset().mockResolvedValue(undefined)
  })

  it('hands a refused filing from a restricted folder or another project to the release, and files when it passes', async () => {
    vi.mocked(recordedRestrictedFolders).mockResolvedValue([VERTRAEGE])
    await expect(requireMayFileFrom(origin, destination('open'))).resolves.toBeUndefined()
    vi.mocked(recordedRestrictedFolders).mockResolvedValue([])
    vi.mocked(recordedSourceProjects).mockResolvedValue(['project_other'])
    await expect(requireMayFileFrom(origin, destination('open'))).resolves.toBeUndefined()
    expect(lift).toHaveBeenCalledTimes(2)
  })

  it('refuses as before when the release refuses', async () => {
    vi.mocked(recordedSourceProjects).mockResolvedValue(['project_other'])
    lift.mockImplementationOnce((_conversation, _locale, _destination, refused) => Promise.reject(refused))
    expect((await refusal(requireMayFileFrom(origin, destination('open')))).action).toBe('filing')
  })

  it('never releases without a person behind the call, nor content of someone’s own shelf', async () => {
    vi.mocked(recordedSourceProjects).mockResolvedValue(['project_other'])
    await refusal(requireMayFileFrom({ conversationId: CONV, locale: 'de' }, destination('open')))
    vi.mocked(personalUseOf).mockResolvedValue({ ownerId: 'user_me', shelf: true, connectors: false })
    expect((await refusal(requireMayFileFrom(origin, destination('open')))).action).toBe('personalShelf')
    expect(lift).not.toHaveBeenCalled()
  })

  it('does not ask for a release where the sources already allow the folder', async () => {
    vi.mocked(recordedRestrictedFolders).mockResolvedValue([VERTRAEGE])
    await expect(requireMayFileFrom(origin, destination(FEES))).resolves.toBeUndefined()
    expect(lift).not.toHaveBeenCalled()
  })
})
