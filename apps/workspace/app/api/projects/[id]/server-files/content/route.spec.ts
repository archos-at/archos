/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'lena@example.test', role: 'member', permissions: [] as string[] }
vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => session) }))
vi.mock('@/lib/file-server/service', () => ({ readServerFile: vi.fn() }))

import { unknownPlace } from '@/lib/file-server/errors'
import { readServerFile } from '@/lib/file-server/service'
import { GET } from './route'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const PATH = '/server/2024_017 Lindengasse/Pläne/S-101_D.pdf'

const open = (query: Record<string, string>) =>
  GET(new Request(`https://office.test/api/projects/${PROJECT}/server-files/content?${new URLSearchParams(query)}`), { params: Promise.resolve({ id: PROJECT }) })

const onServer = (name: string, mimeType: string, content = 'bytes') =>
  vi.mocked(readServerFile).mockImplementation(async () => ({ name, mimeType, size: content.length, modified: '2026-12-11T15:40:00.000Z', stream: new Blob([content]).stream() }))

beforeEach(() => vi.clearAllMocks())

describe('GET /api/projects/[id]/server-files/content', () => {
  it('hands the file through as it lies on the server, and keeps it in no cache', async () => {
    onServer('S-101_D.pdf', 'application/pdf', '%PDF-1.7')
    const response = await open({ path: PATH })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('%PDF-1.7')
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'application/pdf',
      'content-length': '8',
      'last-modified': 'Fri, 11 Dec 2026 15:40:00 GMT',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    })
    expect(readServerFile).toHaveBeenCalledExactlyOnceWith(session, PROJECT, PATH, expect.any(AbortSignal), 'download')
  })

  it('is recorded as opened where the viewer shows it, not as a download', async () => {
    onServer('S-101_D.pdf', 'application/pdf')
    await open({ path: PATH, viewer: '1' })
    expect(readServerFile).toHaveBeenCalledExactlyOnceWith(session, PROJECT, PATH, expect.any(AbortSignal), 'pdf')
  })

  it.each([
    ['S-101_D.pdf', 'application/pdf', 'inline'],
    ['Fassade.png', 'image/png', 'inline'],
    ['Seite.html', 'text/html', 'attachment'],
    ['Logo.svg', 'image/svg+xml', 'attachment'],
    ['Protokoll 14.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'attachment'],
  ])('lets the browser show %s of type %s only as %s', async (name, mimeType, disposition) => {
    onServer(name, mimeType)
    expect((await open({ path: PATH })).headers.get('content-disposition')).toMatch(new RegExp(`^${disposition};`))
  })

  it.each([
    ['no path', {}],
    ['a path outside the office’s server', { path: '/project/Pläne/S-101_D.pdf' }],
  ])('refuses %s, and asks the server nothing', async (_, query) => {
    expect((await open(query as Record<string, string>)).status).toBe(400)
    expect(readServerFile).not.toHaveBeenCalled()
  })

  it('answers a file in a folder that is not linked like one that is not there', async () => {
    vi.mocked(readServerFile).mockRejectedValue(unknownPlace('/server/Buchhaltung/Gehälter.xlsx', ['2024_017 Lindengasse']))
    const response = await open({ path: '/server/Buchhaltung/Gehälter.xlsx' })
    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ details: { reason: 'unknown_path' } })
  })
})
