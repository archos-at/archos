/**
 * @vitest-environment node
 */
import { createServer } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import contract from '../../../contracts/housekeeping-routes.json'
import { ROUTES, configFromEnv, patientPost, runOnce, start } from './housekeeping-clock.js'

const config = { backendUrl: 'http://aiq-api:8000', internalToken: 'token' }
const job = { route: 'ghost-jobs', timeoutMs: 1000 }

function streak() {
  return { failed: vi.fn(), succeeded: vi.fn() }
}

function silentLog() {
  return { log: vi.fn(), error: vi.fn() }
}

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

describe('the Compose housekeeping clock', () => {
  it('calls exactly the routes of contracts/housekeeping-routes.json', () => {
    expect(ROUTES.map(({ route }) => route).sort()).toEqual([...contract.routes].sort())
  })

  it('posts one cycle to the backend route with the internal token', async () => {
    const fetchImpl = vi.fn(async () => response(200, { reaped: [] }))
    const s = streak()
    const result = await runOnce(config, fetchImpl, s, job, silentLog())
    expect(result).toEqual({ reaped: [] })
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://aiq-api:8000/v1/maintenance/housekeeping/ghost-jobs',
      expect.objectContaining({ method: 'POST', headers: { 'x-internal-token': 'token' } })
    )
    expect(s.succeeded).toHaveBeenCalledOnce()
  })

  it('counts a transient failure toward the streak instead of logging an error', async () => {
    const log = silentLog()
    const s = streak()
    expect(await runOnce(config, async () => response(503, {}), s, job, log)).toBeNull()
    expect(s.failed).toHaveBeenCalledOnce()
    expect(log.error).not.toHaveBeenCalled()
  })

  it('logs a non-transient failure, such as a rejected token, as an error', async () => {
    const log = silentLog()
    const s = streak()
    expect(await runOnce(config, async () => response(403, {}), s, job, log)).toBeNull()
    expect(log.error).toHaveBeenCalledOnce()
    expect(s.failed).not.toHaveBeenCalled()
  })

  it('treats an unreachable backend as transient', async () => {
    const s = streak()
    const failing = async () => {
      throw new TypeError('fetch failed')
    }
    expect(await runOnce(config, failing, s, job, silentLog())).toBeNull()
    expect(s.failed).toHaveBeenCalledOnce()
  })

  it('refuses to start without a backend URL and a token', () => {
    expect(() => configFromEnv({ BACKEND_URL: 'http://aiq-api:8000' })).toThrow(/INTERNAL_API_TOKEN/)
    expect(configFromEnv({ BACKEND_URL: 'http://aiq-api:8000/', INTERNAL_API_TOKEN: 't' })).toEqual({
      backendUrl: 'http://aiq-api:8000',
      internalToken: 't',
    })
  })
})

describe('a cycle that runs longer than five minutes', () => {
  it('is not posted through fetch, which would give up on the headers first', async () => {
    const posted = []
    const server = createServer((request, answer) => {
      posted.push([request.url, request.headers['x-internal-token']])
      answer.end('{}')
    })
    await new Promise((done) => server.listen(0, '127.0.0.1', done))
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')))
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      start({ backendUrl: `http://127.0.0.1:${server.address().port}`, internalToken: 'token' })
      await vi.waitFor(() => expect(posted).toHaveLength(ROUTES.length))
      expect(posted.map(([, token]) => token)).toEqual(ROUTES.map(() => 'token'))
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      server.close()
    }
  })

  it('takes an answer that may have no body', async () => {
    const server = createServer((request, answer) => answer.writeHead(204).end())
    await new Promise((done) => server.listen(0, '127.0.0.1', done))
    try {
      const url = `http://127.0.0.1:${server.address().port}/`
      const response = await patientPost(url, { method: 'POST', headers: {}, signal: AbortSignal.timeout(1000) })
      expect(response.status).toBe(204)
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })

  it('still ends at its own budget', async () => {
    const server = createServer(() => {})
    await new Promise((done) => server.listen(0, '127.0.0.1', done))
    try {
      const url = `http://127.0.0.1:${server.address().port}/`
      await expect(patientPost(url, { method: 'POST', headers: {}, signal: AbortSignal.timeout(50) })).rejects.toThrow()
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
})
