/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api/errors'
import { DESIGN_PREVIEW_PATH, makeDesignSample, type DesignSampleRequest } from './preview-client'

const REQUEST: DesignSampleRequest = {
  format: 'pdf',
  design: { name: 'Büro Berger', scope: 'organization', revision: 'a'.repeat(64), files: [] },
  skill: [{ path: 'scripts/memo.js', base64: 'eA==' }],
  imports: [],
}

const SECRET = 'preview-client-secret' // pragma: allowlist secret

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function statusOf(promise: Promise<unknown>): Promise<[number, string]> {
  const error = (await promise.catch((caught: unknown) => caught)) as ApiError
  return [error.status, error.code]
}

describe('makeDesignSample', () => {
  it('posts the system and the skill to the chat tier with the internal token, never to the api tier', async () => {
    vi.stubEnv('BACKEND_CHAT_URL', 'http://chat:8000/')
    vi.stubEnv('BACKEND_URL', 'http://api:8000')
    vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
    const fetchMock = vi.fn(async () =>
      Response.json({
        format: 'pdf',
        name: 'File-note.pdf',
        mediaType: 'application/pdf',
        base64: 'JVBERi0=',
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(makeDesignSample(REQUEST)).resolves.toEqual({
      format: 'pdf',
      name: 'File-note.pdf',
      mediaType: 'application/pdf',
      base64: 'JVBERi0=',
    })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`http://chat:8000${DESIGN_PREVIEW_PATH}`)
    expect((init.headers as Record<string, string>)['x-internal-token']).toBe(SECRET)
    expect(JSON.parse(String(init.body))).toEqual(REQUEST)
  })

  it('is a 503 without a chat tier or with a busy runner, and a 502 when the sample script fails', async () => {
    vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
    vi.stubEnv('BACKEND_CHAT_URL', '')
    expect(await statusOf(makeDesignSample(REQUEST))).toEqual([503, 'SERVICE_UNAVAILABLE'])

    vi.stubEnv('BACKEND_CHAT_URL', 'http://chat:8000')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ detail: { error: 'busy' } }, { status: 503 }))
    )
    expect(await statusOf(makeDesignSample(REQUEST))).toEqual([503, 'SERVICE_UNAVAILABLE'])

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ detail: { error: 'TypeError: x' } }, { status: 422 }))
    )
    const failed = (await makeDesignSample(REQUEST).catch((caught: unknown) => caught)) as ApiError
    expect([failed.status, failed.code, failed.details]).toEqual([
      502,
      'PREVIEW_FAILED',
      { reason: 'TypeError: x' },
    ])
  })
})
