/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

const receiveLinkedUpload = vi.hoisted(() => vi.fn())
vi.mock('@/lib/documents/upload-links', () => ({ receiveLinkedUpload }))

import { ForbiddenError } from '@/lib/api/errors'
import { OPTIONS, PUT } from './route'

const context = { params: Promise.resolve({ id: 's-1' }) }
const put = () => PUT(new Request('https://app.example.test/api/documents/upload-links/s-1', { method: 'PUT', body: 'x' }) as never, context as never)

describe('the upload link, called from a view’s sandboxed frame', () => {
  it('lets a page of any origin read the answer, the refusal too', async () => {
    receiveLinkedUpload.mockResolvedValueOnce({ stagedFileId: 's-1' })
    const stored = await put()
    expect([stored.status, stored.headers.get('access-control-allow-origin')]).toEqual([200, '*'])
    receiveLinkedUpload.mockRejectedValueOnce(new ForbiddenError('The link has expired'))
    const refused = await put()
    expect([refused.status, refused.headers.get('access-control-allow-origin')]).toEqual([403, '*'])
    expect(stored.headers.get('access-control-allow-credentials')).toBeNull()
  })

  it('answers the preflight for a PUT with a content type, and for nothing else', async () => {
    const answer = await OPTIONS(new Request('https://app.example.test/x', { method: 'OPTIONS' }) as never, context as never)
    expect(answer.status).toBe(204)
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'PUT',
      'access-control-allow-headers': 'content-type',
    })
  })
})
