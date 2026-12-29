/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { importJWK, jwtVerify } from 'jose'
import { FILES_PATIENCE_MS, FilesContractBroken, FilesRefusal, FilesUnreachable, files } from './client'

const ORGANIZATION = 'org_one'
const SIGNING_KEY = 'MC4CAQAwBQYDK2VwBCIEIEhvwr5ggytrutlZNh+va/OOlMaooDinOXzjRjPNw2Xr'
const VERIFYING_KEY = { crv: 'Ed25519', x: 'IUiFeuMQrCW3VIXOnxOMoqHo6sksi-0F04kCNLhAnwE', kty: 'OKP' }
const FILE = '00000000-0000-0000-0000-000000000065'
const stored = { id: FILE, home: 'project.one', media: 'application/pdf', size: 3, sha256: 'ab', pages: null, created: '1970-01-01T00:00:00Z' }

function answering(status: number, body: unknown) {
  const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetched)
  return fetched
}

describe('the file service client', () => {
  beforeEach(() => {
    vi.stubEnv('FILES_URL', 'http://files.internal:8700/')
    vi.stubEnv('FILES_SIGNING_KEY', SIGNING_KEY)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('sends an upload to the route the contract names', async () => {
    const fetched = answering(201, stored)

    const file = await files.upload(ORGANIZATION, FILE, { home: 'project.one', limit: 10, contentType: 'application/pdf', body: 'abc', length: 3 })

    const [url, init] = fetched.mock.calls[0]
    expect(url).toBe(`http://files.internal:8700/v1/files/${FILE}?home=project.one&limit=10`)
    expect(init.method).toBe('PUT')
    expect(init.headers).toMatchObject({ 'content-type': 'application/pdf' })
    expect(file).toEqual(stored)
  })

  it('states the length of a stream alone: undici refuses a second one beside what fetch measures', async () => {
    const fetched = answering(201, stored)
    const bytes = Buffer.from('abc')
    const upload = { home: 'project.one', contentType: 'application/pdf', length: 3 }

    await files.upload(ORGANIZATION, FILE, { ...upload, body: bytes })
    await files.upload(ORGANIZATION, FILE, { ...upload, body: new Blob([bytes]).stream() })

    const [measured, streamed] = fetched.mock.calls.map(([, init]) => init.headers as Record<string, string>)
    expect(measured).not.toHaveProperty('content-length')
    expect(streamed).toMatchObject({ 'content-length': '3' })
  })

  it('proves the organisation by a token it signs for the call', async () => {
    const fetched = answering(200, stored)

    await files.file(ORGANIZATION, FILE)

    const sent = fetched.mock.calls[0][1].headers as Record<string, string>
    expect(Object.keys(sent)).toEqual(['authorization'])
    const { payload } = await jwtVerify(sent.authorization.replace(/^Bearer /, ''), await importJWK(VERIFYING_KEY, 'EdDSA'), { audience: 'files' })
    expect(payload).toMatchObject({ org: ORGANIZATION, actor: 'web' })
  })

  it('asks nothing without the key it signs with', async () => {
    vi.stubEnv('FILES_SIGNING_KEY', '')
    const fetched = answering(200, stored)

    await expect(files.file(ORGANIZATION, FILE)).rejects.toMatchObject({ reason: 'token_missing' })
    expect(fetched).not.toHaveBeenCalled()
  })

  it('answers null for a file the service does not hold', async () => {
    answering(404, { error: 'no_such_file', message: 'no such file' })

    expect(await files.file(ORGANIZATION, FILE)).toBeNull()
  })

  it('throws the refusal the service gave, with the file that is already stored', async () => {
    answering(409, { error: 'already_stored', message: 'a file with this id is already stored', file: stored })

    const refusal = await files.copy(ORGANIZATION, FILE, { from: FILE, home: 'project.one' }).catch((error: unknown) => error)

    expect(refusal).toBeInstanceOf(FilesRefusal)
    expect((refusal as FilesRefusal).refused).toMatchObject({ error: 'already_stored', file: stored })
  })

  it('moves an object stored under an old key, and counts one it already moved as moved and a missing one as not there', async () => {
    const adopted = { key: 'org/one/project/p/plan.pdf', bucket: 'grid-org-one', home: 'project.one', contentType: 'application/pdf' }
    const fetched = answering(201, stored)

    expect(await files.adopt(ORGANIZATION, FILE, adopted)).toBe(true)
    const [url, init] = fetched.mock.calls[0]
    expect(url).toBe(`http://files.internal:8700/v1/files/${FILE}?home=project.one&adopt=org%2Fone%2Fproject%2Fp%2Fplan.pdf&adopt_bucket=grid-org-one`)
    expect(init.method).toBe('PUT')

    answering(409, { error: 'already_stored', message: 'a file with this id is already stored', file: stored })
    expect(await files.adopt(ORGANIZATION, FILE, { ...adopted, bucket: null })).toBe(true)
    answering(404, { error: 'no_such_file', message: 'no such file' })
    expect(await files.adopt(ORGANIZATION, FILE, adopted)).toBe(false)
    answering(400, { error: 'bad_request', message: 'adopt names an object no file of this service holds' })
    await expect(files.adopt(ORGANIZATION, FILE, adopted)).rejects.toBeInstanceOf(FilesRefusal)
  })

  it('asks whether an object waits under an old key without moving it, and tells a gone one apart', async () => {
    const old = { key: 'org/one/project/p/plan.pdf', bucket: 'grid-org-one' }
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetched)

    expect(await files.adoptable(ORGANIZATION, old)).toBe(true)
    const [url, init] = fetched.mock.calls[0]
    expect(url).toBe('http://files.internal:8700/v1/adoptable?key=org%2Fone%2Fproject%2Fp%2Fplan.pdf&bucket=grid-org-one')
    expect(init.method).toBe('GET')

    answering(404, { error: 'no_such_file', message: 'no such file' })
    expect(await files.adoptable(ORGANIZATION, { ...old, bucket: null })).toBe(false)
    answering(400, { error: 'bad_request', message: 'adopt names an object no file of this service holds' })
    await expect(files.adoptable(ORGANIZATION, old)).rejects.toBeInstanceOf(FilesRefusal)
  })

  it('reports a server error that is no refusal of the service as unavailable', async () => {
    answering(502, '<html>bad gateway</html>')

    const refusal = await files.usage(ORGANIZATION).catch((error: unknown) => error)

    expect((refusal as FilesRefusal).status).toBe(502)
    expect((refusal as FilesRefusal).refused.error).toBe('unavailable')
  })

  it('reports a 4xx that is no refusal as a broken contract with its status and body, never as unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('documents[0].file: invalid type: null, expected a UUID', { status: 422 })))

    const broken = await files.declareMany(ORGANIZATION, []).catch((error: unknown) => error)

    expect(broken).toBeInstanceOf(FilesContractBroken)
    expect(broken).not.toBeInstanceOf(FilesRefusal)
    expect((broken as FilesContractBroken).status).toBe(422)
    expect((broken as FilesContractBroken).message).toContain('documents[0].file: invalid type: null')
  })

  it.each([
    ['ECONNREFUSED', Object.assign(new Error('connect ECONNREFUSED 10.0.0.9:8700'), { code: 'ECONNREFUSED' })],
    ['ENOTFOUND', Object.assign(new Error('getaddrinfo ENOTFOUND files'), { code: 'ENOTFOUND' })],
    ['UND_ERR_SOCKET', Object.assign(new Error('other side closed'), { name: 'SocketError', code: 'UND_ERR_SOCKET' })],
  ])('reports a service it cannot reach (%s) as unreachable, with the route and the socket code', async (code, cause) => {
    const fetchFailed = new TypeError('fetch failed', { cause })
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(fetchFailed)))

    const unreachable = await files.adoptable(ORGANIZATION, { key: 'org/one/plan.pdf', bucket: null }).catch((error: unknown) => error)

    expect(unreachable).toBeInstanceOf(FilesUnreachable)
    expect(unreachable).toMatchObject({ route: 'adoptable_object', reason: code, cause: fetchFailed })
  })

  it('passes on a fetch that failed for no transport reason, and one the caller aborted', async () => {
    const badUrl = new TypeError('Failed to parse URL from http://files internal', { cause: Object.assign(new TypeError('Invalid URL'), { code: 'ERR_INVALID_URL' }) })
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(badUrl)))
    expect(await files.usage(ORGANIZATION).catch((error: unknown) => error)).toBe(badUrl)

    const stop = new AbortController()
    stop.abort()
    const aborted = new DOMException('This operation was aborted', 'AbortError')
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(aborted)))
    expect(await files.bytes(ORGANIZATION, FILE, { signal: stop.signal }).catch((error: unknown) => error)).toBe(aborted)
  })

  it('gives up on a service that does not answer, as unreachable', async () => {
    vi.useFakeTimers()
    const sent = Promise.withResolvers<void>()
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        sent.resolve()
        return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
      })
    )

    const asked = files.states(ORGANIZATION, ['doc-1']).catch((error: unknown) => error)
    await sent.promise
    await vi.advanceTimersByTimeAsync(FILES_PATIENCE_MS.states)
    const refusal = await asked
    vi.useRealTimers()

    expect(refusal).toBeInstanceOf(FilesUnreachable)
    expect(refusal).toMatchObject({ route: 'states', reason: 'TIMEOUT' })
  })

  it('stops waiting for the bytes once they begin to arrive', async () => {
    vi.useFakeTimers()
    const fetched = answering(200, {})

    await files.bytes(ORGANIZATION, FILE)
    await vi.advanceTimersByTimeAsync(FILES_PATIENCE_MS.bytes * 2)
    vi.useRealTimers()

    expect(fetched.mock.calls[0][1].signal?.aborted).toBe(false)
  })

  it('asks for a range of the PDF form', async () => {
    const fetched = answering(206, {})

    await files.bytes(ORGANIZATION, FILE, { form: 'pdf', range: 'bytes=0-9' })

    const [url, init] = fetched.mock.calls[0]
    expect(url).toBe(`http://files.internal:8700/v1/files/${FILE}/bytes?form=pdf`)
    expect(init.headers).toMatchObject({ range: 'bytes=0-9' })
  })
})
