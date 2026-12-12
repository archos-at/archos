/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const readAgainMock = vi.fn()
vi.mock('@/lib/files/read-again', () => ({
  READ_AGAIN_AT_ONCE: 3,
  readDocumentsAgain: (...args: unknown[]) => readAgainMock(...args),
}))

import { getTenantContext } from '@/lib/db/tenant-context'
import { POST } from './route'

const TOKEN = 'a-real-secret-token'
const A = 'aaaaaaaa-0000-4000-8000-000000000000'
const B = 'bbbbbbbb-0000-4000-8000-000000000000'

const asked = (body: unknown, { token = TOKEN, query = '' }: { token?: string; query?: string } = {}) =>
  new Request(`https://example.test/api/internal/maintenance/read-again${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-token': token },
    body: JSON.stringify(body),
  })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('POST /api/internal/maintenance/read-again', () => {
  it('refuses a wrong token before reading anything (403)', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', TOKEN)

    const response = await POST(asked({ documents: [A] }, { token: 'wrong-token' }))

    expect(response.status).toBe(403)
    expect(readAgainMock).not.toHaveBeenCalled()
  })

  it('declares the named documents, stepped up to reach every office, and answers per document', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', TOKEN)
    const answers = [{ id: A, outcome: 'declared', organizationId: 'org-1', status: 'pending' }]
    let scope: unknown
    readAgainMock.mockImplementation(async () => {
      scope = getTenantContext()
      return answers
    })

    const response = await POST(asked({ documents: [A, B] }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ applied: true, documents: answers })
    expect(readAgainMock).toHaveBeenCalledWith([A, B], { apply: true })
    expect(scope).toMatchObject({ kind: 'platform' })
  })

  it('only checks on ?check=1', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', TOKEN)
    readAgainMock.mockResolvedValue([])

    const response = await POST(asked({ documents: [A] }, { query: '?check=1' }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ applied: false, documents: [] })
    expect(readAgainMock).toHaveBeenCalledWith([A], { apply: false })
  })

  it.each([
    ['no document', { documents: [] }, ''],
    ['more documents than one call takes', { documents: [A, B, A, B] }, ''],
    ['an id that is no uuid', { documents: ['plan.pdf'] }, ''],
    ['a check spelled otherwise', { documents: [A] }, '?check=yes'],
  ])('refuses %s (400) and reads nothing', async (_case, body, query) => {
    vi.stubEnv('INTERNAL_API_TOKEN', TOKEN)

    const response = await POST(asked(body, { query }))

    expect(response.status).toBe(400)
    expect(readAgainMock).not.toHaveBeenCalled()
  })
})
