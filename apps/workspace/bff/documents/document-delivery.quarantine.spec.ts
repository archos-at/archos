import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn(async () => undefined) }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/organizations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/organizations')>()),
  canManageOfficeShelf: vi.fn(() => false),
}))
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { link: vi.fn(), bytes: vi.fn(), thumbnail: vi.fn() },
}))
vi.mock('./repository', () => ({
  folderIsInBin: vi.fn(async () => false),
  findDocumentInOrg: vi.fn(),
}))

import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { Document } from '@/lib/db/schema/documents'
import { files } from '@/lib/files/client'
import { buildDocumentImageUrl } from '@/lib/images/signed-image-url'
import { makeDocument } from '@/test-utils/db-fixtures'
import { mayReadDocument } from './document-reader'
import { findDocumentInOrg } from './repository'
import { getDocumentDownload, getDocumentPreview, getDocumentTextPreview, getDocumentThumbnail, streamDocumentImage } from './document-delivery'

const personOf = (userId: string, permissions: string[] = []): AuthorizedSession =>
  ({ organizationId: 'org-1', userId, email: `${userId}@example.com`, permissions }) as unknown as AuthorizedSession

const member = personOf('member-1')
const uploader = personOf('uploader-1')
const projectAdmin = personOf('admin-1')
const orgAdmin = personOf('owner-1', [ORG_PERMISSIONS.projectsAdminister])

const FILE = '00000000-0000-4000-8000-0000000000f1'

const asked = (): number =>
  vi.mocked(files.link).mock.calls.length + vi.mocked(files.bytes).mock.calls.length + vi.mocked(files.thumbnail).mock.calls.length

const quarantined = (overrides: Partial<Document> = {}): Document =>
  makeDocument({
    id: 'doc-q',
    organizationId: 'org-1',
    fileId: FILE,
    scope: 'project',
    projectId: 'proj-1',
    createdBy: 'uploader-1',
    status: 'quarantined' as const,
    errorMessage: 'quarantined:{"reasons":[{"kind":"iban"}]}',
    ...overrides,
  })

function store(row: Document): void {
  vi.mocked(findDocumentInOrg).mockImplementation(async (_id, _org, reader) => (mayReadDocument(row, reader) ? row : null))
}

type Surface = { name: string; open: (session: AuthorizedSession) => Promise<unknown>; doc: () => Document }

const SURFACES: Surface[] = [
  { name: 'download', open: (session) => getDocumentDownload(session, 'doc-q'), doc: () => quarantined() },
  { name: 'preview', open: (session) => getDocumentPreview(session, 'doc-q'), doc: () => quarantined() },
  {
    name: 'text preview',
    open: (session) => getDocumentTextPreview(session, 'doc-q'),
    doc: () => quarantined({ filename: 'konten.csv', contentType: 'text/csv' }),
  },
  { name: 'thumbnail', open: (session) => getDocumentThumbnail(session, 'doc-q'), doc: () => quarantined() },
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireProjectAccess).mockImplementation(async (session, _projectId, permission) => {
    if (permission === 'project:manage' && session.userId !== 'admin-1') throw new ForbiddenError()
    return { role: 'project-viewer' } as Awaited<ReturnType<typeof requireProjectAccess>>
  })
  vi.mocked(canManageOfficeShelf).mockReturnValue(false)
  vi.mocked(files.link).mockResolvedValue({ url: 'https://files.internal/link', expires: '2026-12-08T13:00:00Z' })
  vi.mocked(files.bytes).mockImplementation(async () => new Response('iban;betrag\n', { headers: { 'content-length': '12' } }))
  vi.mocked(files.thumbnail).mockImplementation(async () => new Response('jpeg', { headers: { 'content-length': '4' } }))
})

describe.each(SURFACES)('the $name of a quarantined project document', ({ open, doc }) => {
  beforeEach(() => {
    store(doc())
  })

  it('does not exist for a project member who did not upload it', async () => {
    await expect(open(member)).rejects.toBeInstanceOf(NotFoundError)
    expect(asked()).toBe(0)
  })

  it('is served to its uploader', async () => {
    await expect(open(uploader)).resolves.toBeDefined()
  })

  it("is served to the project's admin, who reviews it", async () => {
    await expect(open(projectAdmin)).resolves.toBeDefined()
  })

  it("is served to the organization's admin", async () => {
    await expect(open(orgAdmin)).resolves.toBeDefined()
  })
})

describe('the signed image URL of a document that turns held', () => {
  const imageRow = (overrides: Partial<Document> = {}): Document =>
    quarantined({ filename: 'plan.png', contentType: 'image/png', ...overrides })
  const before = imageRow({ status: 'completed' as const, errorMessage: null, screeningOutcome: 'clean' })

  async function mintThenStream(session: AuthorizedSession, atMint: Document, atUse: Document): Promise<Response> {
    store(atMint)
    const { url } = await getDocumentThumbnail(session, 'doc-q')
    if (!url?.startsWith('/api/')) throw new Error(`expected a signed same-origin URL, got ${url}`)
    store(atUse)
    vi.mocked(files.thumbnail).mockClear()
    return streamDocumentImage('doc-q', new URL(url, 'https://grid.test').searchParams)
  }

  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-signing-secret')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('answers 404 to a member whose URL was minted before the verdict', async () => {
    await expect(mintThenStream(member, before, imageRow())).rejects.toBeInstanceOf(NotFoundError)
    expect(asked()).toBe(0)
  })

  it('answers 404 to the earlier uploader, once somebody else re-uploaded it', async () => {
    const reuploaded = imageRow({ createdBy: 'member-1' })
    await expect(mintThenStream(uploader, before, reuploaded)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('answers 404 to the uploader of the held bytes too', async () => {
    await expect(mintThenStream(uploader, before, imageRow())).rejects.toBeInstanceOf(NotFoundError)
    expect(asked()).toBe(0)
  })

  it('is not minted for a reviewer on a held row', async () => {
    store(imageRow())
    await expect(getDocumentThumbnail(projectAdmin, 'doc-q')).resolves.toEqual({ url: null })
  })

  it('streams to a member while the row stays screened', async () => {
    const response = await mintThenStream(member, before, before)
    expect(response.status).toBe(200)
  })
})

describe('a document whose screening passed', () => {
  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-signing-secret')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('is served to every project member as before', async () => {
    store(quarantined({ status: 'completed' as const, errorMessage: null, screeningOutcome: 'clean' }))
    await expect(getDocumentDownload(member, 'doc-q')).resolves.toMatchObject({ filename: 'plan.pdf' })
  })

  it('shows its thumbnail', async () => {
    store(quarantined({ status: 'completed' as const, errorMessage: null, screeningOutcome: 'clean' }))
    const { url } = await getDocumentThumbnail(member, 'doc-q')
    expect(url).toMatch(/^\/api\/documents\/doc-q\/image\?/)
    expect(files.thumbnail).toHaveBeenCalledWith('org-1', FILE)
  })
})

describe.each([
  ['uploaded', null],
  ['pending', null],
  ['processing', null],
  ['failed', null],
] as const)('a project upload at %s with no verdict', (status, screeningOutcome) => {
  beforeEach(() => {
    store(quarantined({ status, errorMessage: null, screeningOutcome }))
  })

  it('does not exist for a project member who did not upload it', async () => {
    await expect(getDocumentDownload(member, 'doc-q')).rejects.toBeInstanceOf(NotFoundError)
    expect(asked()).toBe(0)
  })

  it('is served to its uploader and to a reviewer', async () => {
    await expect(getDocumentDownload(uploader, 'doc-q')).resolves.toBeDefined()
    await expect(getDocumentDownload(projectAdmin, 'doc-q')).resolves.toBeDefined()
  })

  it('has no thumbnail, for its uploader and its reviewer too', async () => {
    await expect(getDocumentThumbnail(uploader, 'doc-q')).resolves.toEqual({ url: null })
    await expect(getDocumentThumbnail(projectAdmin, 'doc-q')).resolves.toEqual({ url: null })
  })
})

describe('a held document re-dispatched with an earlier pass on record', () => {
  it('stays served to members: the verdict on these bytes passed', async () => {
    store(quarantined({ status: 'pending' as const, errorMessage: null, screeningOutcome: 'released' }))
    await expect(getDocumentDownload(member, 'doc-q')).resolves.toBeDefined()
  })
})

describe('a quarantined Bürobibliothek document', () => {
  beforeEach(() => {
    store(quarantined({ scope: 'office_shelf', projectId: null }))
  })

  it('does not exist for an org member who did not upload it', async () => {
    await expect(getDocumentDownload(member, 'doc-q')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('is served to its uploader and to a curator', async () => {
    await expect(getDocumentDownload(uploader, 'doc-q')).resolves.toBeDefined()
    vi.mocked(canManageOfficeShelf).mockReturnValue(true)
    await expect(getDocumentDownload(member, 'doc-q')).resolves.toBeDefined()
  })
})

describe('the preview of a held image', () => {
  const heldImage = () =>
    quarantined({ status: 'processing' as const, errorMessage: null, filename: 'scan.png', contentType: 'image/png' })

  beforeEach(() => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-secret')
  })

  it.each([
    ['its uploader', uploader],
    ["the project's admin, who reviews it", projectAdmin],
  ])('gives %s a link to the file and no optimizer URL', async (_label, session) => {
    store(heldImage())
    await expect(getDocumentPreview(session, 'doc-q')).resolves.toMatchObject({
      url: 'https://files.internal/link',
      imageUrl: null,
    })
  })

  it('is not served through a signed URL, whoever it names', async () => {
    store(heldImage())
    for (const person of ['uploader-1', 'admin-1']) {
      const signed = new URL(buildDocumentImageUrl('org-1', person, 'doc-q', 'original')!, 'https://grid.test')
      await expect(streamDocumentImage('doc-q', signed.searchParams)).rejects.toBeInstanceOf(NotFoundError)
    }
    expect(asked()).toBe(0)
  })

  it('once screened, is previewed through the optimizer URL that then serves it', async () => {
    store(heldImage())
    vi.mocked(findDocumentInOrg).mockImplementation(async (_id, _org, reader) => {
      const screened = quarantined({
        status: 'completed' as const,
        errorMessage: null,
        screeningOutcome: 'clean',
        filename: 'scan.png',
        contentType: 'image/png',
      })
      return mayReadDocument(screened, reader) ? screened : null
    })
    const preview = await getDocumentPreview(member, 'doc-q')
    expect(preview.imageUrl).toBeTruthy()
    const response = await streamDocumentImage('doc-q', new URL(preview.imageUrl!, 'https://grid.test').searchParams)
    expect(response.status).toBe(200)
  })
})
