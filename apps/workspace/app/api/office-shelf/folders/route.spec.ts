/**
 * @vitest-environment node
 *
 * The Archiv's folder routes — the same handlers as a project's
 * (`@/lib/documents/folder-route-handlers`) with the Archiv's service behind
 * them, so what is pinned here is that the shapes match
 * (`{ folders }`, 201 `{ folder }`, `{ documentsMoved, foldersMoved }`,
 * `{ folders, folderIdByPath }`), the feature gate holds, and a refusal from the
 * service is a 400 and a missing permission a 403 (ADR-0078).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user-1',
    organizationId: 'org-1',
    email: 'test@grid.com',
    role: 'member',
    permissions: [],
    featureFlags: null,
  }),
}))

vi.mock('@/lib/office-shelf/folder-service', () => ({
  listOfficeShelfFolders: vi.fn(),
  createOfficeShelfFolder: vi.fn(),
  updateOfficeShelfFolder: vi.fn(),
  deleteOfficeShelfFolder: vi.fn(),
  ensureOfficeShelfFolderPaths: vi.fn(),
}))

vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: vi.fn(() => false) }))

vi.mock('@/lib/upload-screening/service', () => ({
  maskChatText: vi.fn(async (_organizationId: string, text: string) => ({ text: text.replace(/\S+@\S+/g, '[E-Mail]') })),
}))

vi.mock('@/lib/authz/feature-flags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/feature-flags')>()),
  isOfficeStandardsEnabled: vi.fn(() => false),
}))

import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { ForbiddenError } from '@/lib/api/errors'
import { isOfficeStandardsEnabled } from '@/lib/authz/feature-flags'
import {
  createOfficeShelfFolder,
  deleteOfficeShelfFolder,
  ensureOfficeShelfFolderPaths,
  listOfficeShelfFolders,
  updateOfficeShelfFolder,
} from '@/lib/office-shelf/folder-service'
import { GET, POST } from './route'
import { DELETE, PATCH } from './[folderId]/route'
import { POST as ENSURE } from './ensure/route'

const FOLDER_ID = '00000000-0000-4000-8000-000000000001'
const folder = {
  id: FOLDER_ID,
  projectId: null,
  parentId: null,
  name: 'Normen',
  path: 'Normen',
  description: null,
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-01T00:00:00Z'),
}

const json = (url: string, method: string, body: unknown) =>
  new NextRequest(`https://grid.test${url}`, {
    method,
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
const item = { params: Promise.resolve({ folderId: FOLDER_ID }) }
const noParams = { params: Promise.resolve({}) }

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/office-shelf/folders while the office keeps its standards in their own tab', () => {
  const standards = { ...folder, id: '00000000-0000-4000-8000-000000000002', name: 'Grundlagen des Büros', path: 'Grundlagen des Büros' }
  const topic = { ...folder, id: '00000000-0000-4000-8000-000000000003', parentId: standards.id, name: 'Brandschutz', path: 'Grundlagen des Büros/Brandschutz' }

  it('leaves the standards tree out of the Ordner tab', async () => {
    vi.mocked(isOfficeStandardsEnabled).mockReturnValue(true)
    vi.mocked(listOfficeShelfFolders).mockResolvedValue([folder, standards, topic])

    const body = await (await GET(new NextRequest('https://grid.test/api/office-shelf/folders'), noParams)).json()

    expect(body.folders.map((row: { name: string }) => row.name)).toEqual(['Normen'])
  })

  it('shows every folder while the standards tab is off', async () => {
    vi.mocked(isOfficeStandardsEnabled).mockReturnValue(false)
    vi.mocked(listOfficeShelfFolders).mockResolvedValue([folder, standards, topic])

    const body = await (await GET(new NextRequest('https://grid.test/api/office-shelf/folders'), noParams)).json()

    expect(body.folders).toHaveLength(3)
  })
})

describe('GET /api/office-shelf/folders for the agent', () => {
  const described = { ...folder, description: 'Fragen an bauamt@example.at' }

  it('screens what the office wrote a folder is for before the agent reads it', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(true)
    vi.mocked(listOfficeShelfFolders).mockResolvedValue([described])

    const body = await (await GET(new NextRequest('https://grid.test/api/office-shelf/folders'), noParams)).json()

    expect(body.folders[0].description).toBe('Fragen an [E-Mail]')
  })

  it('hands a person the description as written', async () => {
    vi.mocked(actingReaderIsAgent).mockReturnValue(false)
    vi.mocked(listOfficeShelfFolders).mockResolvedValue([described])

    const body = await (await GET(new NextRequest('https://grid.test/api/office-shelf/folders'), noParams)).json()

    expect(body.folders[0].description).toBe('Fragen an bauamt@example.at')
  })
})

describe('POST /api/office-shelf/folders', () => {
  it('creates a folder and answers 201 { folder }', async () => {
    vi.mocked(createOfficeShelfFolder).mockResolvedValue({ ok: true, folder })

    const response = await POST(json('/api/office-shelf/folders', 'POST', { name: 'Normen' }), noParams)

    expect(response.status).toBe(201)
    expect((await response.json()).folder.name).toBe('Normen')
    expect(createOfficeShelfFolder).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1' }), {
      name: 'Normen',
      parentId: null,
    })
  })

  it('turns a refusal from the service into a 400', async () => {
    vi.mocked(createOfficeShelfFolder).mockResolvedValue({ ok: false, error: 'Folder name is reserved.' })

    const response = await POST(json('/api/office-shelf/folders', 'POST', { name: 'CON' }), noParams)

    expect(response.status).toBe(400)
  })

  it('answers 403 for a member without org:office_shelf:manage', async () => {
    vi.mocked(createOfficeShelfFolder).mockRejectedValue(new ForbiddenError())

    const response = await POST(json('/api/office-shelf/folders', 'POST', { name: 'Normen' }), noParams)

    expect(response.status).toBe(403)
  })
})

describe('PATCH and DELETE /api/office-shelf/folders/[folderId]', () => {
  it('renames and moves, an explicit null parent meaning the root', async () => {
    vi.mocked(updateOfficeShelfFolder).mockResolvedValue({ ok: true, folder })

    const response = await PATCH(
      json(`/api/office-shelf/folders/${FOLDER_ID}`, 'PATCH', { name: 'Neu', parentId: null }),
      item,
    )

    expect(response.status).toBe(200)
    expect((await response.json()).folder.id).toBe(FOLDER_ID)
    expect(updateOfficeShelfFolder).toHaveBeenCalledWith(expect.anything(), {
      folderId: FOLDER_ID,
      name: 'Neu',
      parentId: null,
    })
  })

  it('refuses a service refusal of a description as a 400 in its words', async () => {
    vi.mocked(updateOfficeShelfFolder).mockResolvedValue({ ok: false, error: 'A folder description may be at most 500 characters.' })
    const response = await PATCH(json(`/api/office-shelf/folders/${FOLDER_ID}`, 'PATCH', { description: 'x'.repeat(600) }), item)
    expect(response.status).toBe(400)
  })

  it('marks a taken name with its reason, so the browser can say which name is in the way', async () => {
    vi.mocked(updateOfficeShelfFolder).mockResolvedValue({ ok: false, error: 'A folder with this name already exists here.' })
    const response = await PATCH(json(`/api/office-shelf/folders/${FOLDER_ID}`, 'PATCH', { parentId: null }), item)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ details: { reason: 'folder-name-taken' } })
  })

  it('moves the folder to the bin and says until when it is restorable', async () => {
    vi.mocked(deleteOfficeShelfFolder).mockResolvedValue({
      ok: true,
      result: { documentsBinned: 3, foldersBinned: 1, purgeAfter: new Date('2026-12-08T10:00:00.000Z') },
    })

    const response = await DELETE(
      new NextRequest(`https://grid.test/api/office-shelf/folders/${FOLDER_ID}`, { method: 'DELETE' }),
      item,
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ documentsBinned: 3, foldersBinned: 1, purgeAfter: '2026-12-08T10:00:00.000Z' })
    expect(deleteOfficeShelfFolder).toHaveBeenCalledWith(expect.anything(), FOLDER_ID, expect.any(Request))
  })

  it('is a 400 for a folder that is not on the shelf', async () => {
    vi.mocked(deleteOfficeShelfFolder).mockResolvedValue({ ok: false, error: 'Folder not found.' })

    const response = await DELETE(
      new NextRequest(`https://grid.test/api/office-shelf/folders/${FOLDER_ID}`, { method: 'DELETE' }),
      item,
    )

    expect(response.status).toBe(400)
  })
})

describe('POST /api/office-shelf/folders/ensure', () => {
  it('refuses more than 300 paths at the edge', async () => {
    const paths = Array.from({ length: 301 }, (_, index) => `d${index}`)

    const response = await ENSURE(json('/api/office-shelf/folders/ensure', 'POST', { paths }), noParams)

    expect(response.status).toBe(400)
    expect(ensureOfficeShelfFolderPaths).not.toHaveBeenCalled()
  })
})
