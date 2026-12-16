import { describe, expect, it, vi } from 'vitest'
import { REQUEST_ID_HEADER, resolveRequestId, shortRequestId } from './request-id'
import { errorResponse } from './handler'
import { BadRequestError, TooManyRequestsError } from './errors'

const makeRequest = (headers: Record<string, string> = {}): Request =>
  new Request('https://piloti.test/api/documents/doc_1', { headers })

describe('resolveRequestId', () => {
  it('refuses an inbound id that would forge a log line or inject a header', () => {
    const forged = makeRequest({ 'x-request-id': 'abc\r\nX-Admin: true' })

    const id = resolveRequestId(forged)

    expect(id).not.toContain('\n')
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('refuses an id that is too short to be one, and one that is absurdly long', () => {
    expect(resolveRequestId(makeRequest({ 'x-request-id': 'abc' }))).toMatch(/^[0-9a-f-]{36}$/)
    expect(resolveRequestId(makeRequest({ 'x-request-id': 'a'.repeat(500) }))).toMatch(
      /^[0-9a-f-]{36}$/,
    )
  })
})

describe('shortRequestId', () => {
  it('is a literal prefix, so grepping what the user read aloud finds the log line', () => {
    const id = '3f2a1b4c-9d8e-4f70-bc21-0a5d6e7f8091'

    expect(shortRequestId(id)).toBe('3f2a1b4c')
    expect(id.startsWith(shortRequestId(id))).toBe(true)
  })
})

describe('errorResponse', () => {
  it('puts the id in the body and in the header, and they are the same id', async () => {
    const request = makeRequest()

    const response = errorResponse(new BadRequestError('from and to are required'), request)
    const body = (await response.json()) as { requestId?: string; code?: string }

    expect(response.status).toBe(400)
    expect(body.code).toBe('BAD_REQUEST')
    expect(body.requestId).toBe(resolveRequestId(request))
    expect(response.headers.get(REQUEST_ID_HEADER)).toBe(body.requestId)
  })

  it('logs the same id it returned, so the two ends of the handshake meet', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const request = makeRequest()

    const response = errorResponse(new Error('boom'), request)
    const body = (await response.json()) as { requestId?: string }

    expect(response.status).toBe(500)
    expect(error.mock.calls[0]?.[0]).toContain(`requestId=${body.requestId}`)
    error.mockRestore()
  })

  it('logs the path of a failed request without its query, so an upload link token never reaches a log line', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const request = new Request('https://piloti.test/api/documents/upload-links/6f1c?token=eyJwYXlsb2FkIn0.c2lnbmF0dXJl', { method: 'PUT' })

    errorResponse(new Error('boom'), request)

    expect(error).toHaveBeenCalled()
    expect(error.mock.calls[0]?.[0]).toContain('PUT /api/documents/upload-links/6f1c ')
    expect(JSON.stringify(error.mock.calls.map((call) => call.map(String)))).not.toContain('c2lnbmF0dXJl')
    error.mockRestore()
  })

  it('keeps the rate-limit headers a 429 needs while adding its own', async () => {
    const request = makeRequest()
    const decision = {
      allowed: false,
      limit: 10,
      remaining: 0,
      resetAt: Date.now() + 1000,
      retryAfterSeconds: 30,
    }

    const response = errorResponse(
      new TooManyRequestsError(decision as unknown as TooManyRequestsError['decision']),
      request,
    )

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBeTruthy()
    expect(response.headers.get(REQUEST_ID_HEADER)).toBeTruthy()
  })
})
