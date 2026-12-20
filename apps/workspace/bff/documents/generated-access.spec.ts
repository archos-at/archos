/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConversationConfinedError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { personalShelfUseOf } from '@/lib/conversations/personal-shelf-use'
import { folderReadOnlyError, requireFolderWrite } from '@/lib/authz/folder-access'
import { makeProject } from '@/test-utils/db-fixtures'
import { GENERATED_DOCUMENT_PRODUCERS, fileGeneratedDocument } from './generated'
import { FOLDER, SESSION, filingInput, render, storedAsSent } from './generated.fixtures'

const {
  files,
  insertDocument,
  getStorageQuotaBytes,
  declareDocuments,
  requireProjectAccess,
  recordAuditEventOrThrow,
  findProjectInOrg,
  getOrCreateProjectFolderByName,
  findRootProjectFolderByName,
  findProjectFolder,
  findDocumentAuthoredByRef,
  recordedRestrictedFolders,
  listProjectFolderTree,
} = vi.hoisted(() => ({
  findProjectFolder: vi.fn(),
  files: { upload: vi.fn(), forgetFile: vi.fn() },
  insertDocument: vi.fn(),
  getStorageQuotaBytes: vi.fn(),
  declareDocuments: vi.fn(),
  requireProjectAccess: vi.fn(),
  recordAuditEventOrThrow: vi.fn(),
  findProjectInOrg: vi.fn(),
  getOrCreateProjectFolderByName: vi.fn(),
  findRootProjectFolderByName: vi.fn(),
  findDocumentAuthoredByRef: vi.fn(),
  recordedRestrictedFolders: vi.fn(),
  listProjectFolderTree: vi.fn(),
}))

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/conversations/personal-shelf-use', () => ({ personalShelfUseOf: vi.fn(async () => null) }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments }))
vi.mock('@/lib/storage/service', () => ({ getStorageQuotaBytes, STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left' }))
vi.mock('./shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEventOrThrow }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg }))
vi.mock('@/lib/projects/folder-service', () => ({
  getOrCreateProjectFolderByName,
  findRootProjectFolderByName,
  findProjectFolder,
}))
vi.mock('@/lib/conversations/restricted-use', () => ({
  recordedRestrictedFolders,
  recordedSourceProjects: async () => [],
}))
vi.mock('@/lib/authz/folder-access-repository', () => ({ listProjectFolderTree }))
vi.mock('./repository', () => ({ findDocumentAuthoredByRef, deleteProjectDocument: vi.fn(), insertDocument }))

const file = () => fileGeneratedDocument(filingInput())

beforeEach(() => {
  vi.clearAllMocks()
  requireProjectAccess.mockResolvedValue({ role: 'editor' })
  findDocumentAuthoredByRef.mockResolvedValue(null)
  findProjectInOrg.mockResolvedValue(makeProject({ id: 'proj-1', collectionName: 'proj_abc' }))
  getOrCreateProjectFolderByName.mockResolvedValue(FOLDER)
  findRootProjectFolderByName.mockResolvedValue(FOLDER)
  recordedRestrictedFolders.mockResolvedValue([])
  listProjectFolderTree.mockResolvedValue([])
  getStorageQuotaBytes.mockResolvedValue(1_000_000)
  files.upload.mockImplementation(storedAsSent)
  files.forgetFile.mockResolvedValue(undefined)
  insertDocument.mockResolvedValue(undefined)
  declareDocuments.mockResolvedValue([])
  recordAuditEventOrThrow.mockResolvedValue(undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('project:documents:write and project:documents:generate', () => {
  it('refuses a session without project:documents:write, before any byte is written', async () => {
    requireProjectAccess.mockRejectedValue(new ForbiddenError('project:documents:write required'))

    await expect(file()).rejects.toBeInstanceOf(ForbiddenError)

    expect(render).not.toHaveBeenCalled()
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
    expect(recordAuditEventOrThrow).not.toHaveBeenCalled()
  })

  it('requires the write permission with the legacy umbrella the upload path accepts', async () => {
    await file()
    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, 'proj-1', [
      'project:documents:write',
      'project:edit',
    ])
  })

  describe('project:documents:generate', () => {
    const grantAllBut = (withheld: string) =>
      requireProjectAccess.mockImplementation(
        async (_session: unknown, _projectId: string, permission: string | readonly string[]) => {
          const asked = Array.isArray(permission) ? permission : [permission as string]
          if (asked.includes(withheld)) throw new ForbiddenError(`${withheld} required`)
          return { role: 'editor' }
        },
      )

    it('is required IN ADDITION to the write permission, not instead of it', async () => {
      await file()

      expect(requireProjectAccess.mock.calls.map((call) => call[2])).toEqual([
        ['project:documents:write', 'project:edit'],
        'project:documents:generate',
      ])
    })

    it('does NOT accept the legacy project:edit umbrella for machine authorship', async () => {
      await file()

      const asked = requireProjectAccess.mock.calls
        .map((call) => call[2])
        .filter((permission: string | readonly string[]) =>
          (Array.isArray(permission) ? permission : [permission as string]).includes(
            'project:documents:generate',
          ),
        )
      expect(asked).toEqual(['project:documents:generate'])
    })

    it('refuses a session that may upload but may not generate, before any byte is written', async () => {
      grantAllBut('project:documents:generate')

      await expect(file()).rejects.toBeInstanceOf(ForbiddenError)

      expect(render).not.toHaveBeenCalled()
      expect(files.upload).not.toHaveBeenCalled()
      expect(insertDocument).not.toHaveBeenCalled()
      expect(recordAuditEventOrThrow).not.toHaveBeenCalled()
    })

    it('still refuses a session that may generate but may not write documents', async () => {
      grantAllBut('project:documents:write')

      await expect(file()).rejects.toBeInstanceOf(ForbiddenError)
      expect(files.upload).not.toHaveBeenCalled()
      expect(insertDocument).not.toHaveBeenCalled()
    })

    it('gates every producer, because the gate is on the service and not on a route', async () => {
      grantAllBut('project:documents:generate')

      for (const producer of GENERATED_DOCUMENT_PRODUCERS) {
        await expect(
          fileGeneratedDocument(filingInput({ producer, ref: 'ref-1', title: 'Ablauf' })),
        ).rejects.toBeInstanceOf(ForbiddenError)
      }
      expect(insertDocument).not.toHaveBeenCalled()
    })
  })
})

describe('the agent-authored-documents feature flag', () => {
  it('files where nobody signs in — a rollout is on there', async () => {
    await file()
    expect(insertDocument).toHaveBeenCalledTimes(1)
  })

  it('refuses when the organization lacks the flag, before any permission is read', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'true')

    await expect(
      fileGeneratedDocument(filingInput({ session: { ...SESSION, featureFlags: [] }, title: 'Brandschutz' })),
    ).rejects.toBeInstanceOf(ForbiddenError)

    expect(requireProjectAccess).not.toHaveBeenCalled()
    expect(render).not.toHaveBeenCalled()
    expect(files.upload).not.toHaveBeenCalled()
  })

  it('follows the per-org WorkOS flag where people sign in', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'true')

    await expect(
      fileGeneratedDocument(filingInput({ session: { ...SESSION, featureFlags: [] }, title: 'Brandschutz' })),
    ).rejects.toBeInstanceOf(ForbiddenError)
    expect(insertDocument).not.toHaveBeenCalled()

    await fileGeneratedDocument(
      filingInput({ session: { ...SESSION, featureFlags: ['agent-authored-documents'] }, title: 'Brandschutz' }),
    )
    expect(insertDocument).toHaveBeenCalledTimes(1)
  })
})

describe('filing out of a conversation that drew on a restricted folder (ADR-0087, ADR-0088)', () => {
  const CONTRACTS = 'folder-vertraege'
  const fileFromChat = () =>
    fileGeneratedDocument(
      filingInput({
        producer: 'agent_document',
        ref: 's_conv_1-honorar',
        title: 'Honorarübersicht',
        origin: { conversationId: 's_conv_1', locale: 'de' },
      }),
    )
  const tree = (reportsUnderContracts: boolean) => [
    { id: CONTRACTS, parentId: null, accessMode: 'custom', grants: [{ role: 'org-gf', level: 'write' }] },
    { id: FOLDER.id, parentId: reportsUnderContracts ? CONTRACTS : null, accessMode: 'inherit', grants: [] },
  ]

  beforeEach(() => {
    recordedRestrictedFolders.mockResolvedValue([CONTRACTS])
    listProjectFolderTree.mockResolvedValue(tree(false))
  })

  it('refuses an open Berichte folder before anything is rendered, created or written', async () => {
    const error = await fileFromChat().catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ConversationConfinedError)
    expect((error as ConversationConfinedError).action).toBe('filing')
    expect(recordedRestrictedFolders).toHaveBeenCalledWith('s_conv_1', 'org-1')
    expect(listProjectFolderTree).toHaveBeenCalledWith('org-1', 'proj-1')
    expect(render).not.toHaveBeenCalled()
    expect(getOrCreateProjectFolderByName).not.toHaveBeenCalled()
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('files nothing into a project from a chat that read its owner’s shelf (ADR-0193, rule 4)', async () => {
    recordedRestrictedFolders.mockResolvedValue([])
    vi.mocked(personalShelfUseOf).mockResolvedValueOnce({ ownerId: 'user-1' })

    const error = await fileFromChat().catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ConversationConfinedError)
    expect((error as ConversationConfinedError).action).toBe('personalShelf')
    expect(render).not.toHaveBeenCalled()
    expect(files.upload).not.toHaveBeenCalled()
  })

  it('judges a Berichte folder that does not exist yet as the open root folder it would become', async () => {
    findRootProjectFolderByName.mockResolvedValue(null)

    await expect(fileFromChat()).rejects.toBeInstanceOf(ConversationConfinedError)
    expect(getOrCreateProjectFolderByName).not.toHaveBeenCalled()
  })

  it('files into a Berichte folder whose path carries every folder the conversation drew on', async () => {
    listProjectFolderTree.mockResolvedValue(tree(true))

    await fileFromChat()

    expect(insertDocument).toHaveBeenCalledTimes(1)
  })

  it('files from a conversation that drew on nothing without reading the folder tree', async () => {
    recordedRestrictedFolders.mockResolvedValue([])
    await fileFromChat()

    expect(listProjectFolderTree).not.toHaveBeenCalled()
    expect(insertDocument).toHaveBeenCalledTimes(1)
  })
})

describe('filing into a folder the commissioning person may only read (ADR-0088)', () => {
  const fileReadOnly = () =>
    fileGeneratedDocument(filingInput({ ref: 'ref-read-only', title: 'Bericht' }))

  it('refuses a read-only Berichte with a typed 403 before anything is rendered or written', async () => {
    vi.mocked(requireFolderWrite).mockRejectedValueOnce(folderReadOnlyError())

    await expect(fileReadOnly()).rejects.toBeInstanceOf(ForbiddenError)
    expect(requireFolderWrite).toHaveBeenCalledWith(SESSION, 'proj-1', [FOLDER.id])
    expect(render).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('asks again for a Berichte created (or raced) after the first check', async () => {
    findRootProjectFolderByName.mockResolvedValue(null)
    await fileReadOnly()
    expect(requireFolderWrite).toHaveBeenNthCalledWith(1, SESSION, 'proj-1', [null])
    expect(requireFolderWrite).toHaveBeenNthCalledWith(2, SESSION, 'proj-1', [FOLDER.id])
  })
})

describe('filing into a folder the person chose', () => {
  const PROTOKOLLE = { ...FOLDER, id: 'folder-protokolle', name: 'Protokolle', path: 'Planung/Protokolle' }
  const fileInto = (folderId: string | null) => fileGeneratedDocument(filingInput({ ref: 'ref-chosen', folderId }))

  beforeEach(() => {
    findProjectFolder.mockImplementation(async (_projectId: string, folderId: string) =>
      folderId === PROTOKOLLE.id ? PROTOKOLLE : null,
    )
  })

  it('files into the chosen folder and never creates Berichte', async () => {
    const filed = await fileInto(PROTOKOLLE.id)

    expect(filed.folderId).toBe(PROTOKOLLE.id)
    expect(findProjectFolder).toHaveBeenCalledWith('proj-1', PROTOKOLLE.id, 'org-1')
    expect(requireFolderWrite).toHaveBeenCalledWith(SESSION, 'proj-1', [PROTOKOLLE.id])
    expect(getOrCreateProjectFolderByName).not.toHaveBeenCalled()
    expect(insertDocument.mock.calls[0][0]).toMatchObject({ folderId: PROTOKOLLE.id })
  })

  it('files at the project root for null, checked as the root', async () => {
    const filed = await fileInto(null)

    expect(filed.folderId).toBeNull()
    expect(requireFolderWrite).toHaveBeenCalledWith(SESSION, 'proj-1', [null])
    expect(getOrCreateProjectFolderByName).not.toHaveBeenCalled()
    expect(insertDocument.mock.calls[0][0]).toMatchObject({ folderId: null })
  })

  it('refuses a folder of another project with 404, before anything is rendered or written', async () => {
    await expect(fileInto('folder-of-another-project')).rejects.toBeInstanceOf(NotFoundError)

    expect(findProjectFolder).toHaveBeenCalledWith('proj-1', 'folder-of-another-project', 'org-1')
    expect(render).not.toHaveBeenCalled()
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('refuses a chosen folder the person may only read, before anything is rendered or written', async () => {
    vi.mocked(requireFolderWrite).mockRejectedValueOnce(folderReadOnlyError())

    await expect(fileInto(PROTOKOLLE.id)).rejects.toBeInstanceOf(ForbiddenError)
    expect(requireFolderWrite).toHaveBeenCalledWith(SESSION, 'proj-1', [PROTOKOLLE.id])
    expect(render).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('still requires the generate permission for a chosen folder', async () => {
    requireProjectAccess.mockImplementation(async (_s: unknown, _p: string, permission: string | readonly string[]) => {
      if (permission === 'project:documents:generate') throw new ForbiddenError('project:documents:generate required')
      return { role: 'editor' }
    })

    await expect(fileInto(PROTOKOLLE.id)).rejects.toBeInstanceOf(ForbiddenError)
    expect(insertDocument).not.toHaveBeenCalled()
  })
})
