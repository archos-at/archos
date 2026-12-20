/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { MAX_DICTATION_AUDIO_BYTES, dictationFormatOf } from './contract'
import { dictationSecondsBucket, transcribeDictation } from './service'

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))

const { captureServer } = vi.hoisted(() => ({ captureServer: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer }))

const session = {
  userId: 'user_1',
  organizationId: 'org_1',
} as unknown as AuthorizedSession

const fetchMock = vi.fn<typeof fetch>()

function webm(bytes = 16): Blob {
  return new Blob([new Uint8Array(bytes)], { type: 'audio/webm;codecs=opus' })
}

function backendReply(body: object, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  fetchMock.mockReset()
  captureServer.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('INTERNAL_API_TOKEN', 'secret')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('dictationFormatOf', () => {
  test.each([
    ['audio/webm;codecs=opus', 'webm'],
    ['audio/mp4', 'm4a'],
    ['audio/ogg;codecs=opus', 'ogg'],
    ['audio/wav', null],
    ['', null],
  ])('%s is sent as %s', (mimeType, format) => {
    expect(dictationFormatOf(mimeType)).toBe(format)
  })
})

describe('transcribeDictation', () => {
  test('sends the recording, the member and the UI language, never a fixed transcription language', async () => {
    fetchMock.mockResolvedValue(backendReply({ text: 'Prüf das Stiegenhaus, the fire rating.' }))

    const result = await transcribeDictation(session, {
      audio: webm(),
      durationMs: 4200,
      locale: 'de',
      context: 'Kurz vorweg:',
      part: 1,
      previous: 'erstens die Fenster',
    })

    expect(result).toEqual({
      text: 'Prüf das Stiegenhaus, the fire rating.',
      transcript: 'Prüf das Stiegenhaus, the fire rating.',
      polished: false,
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://backend:8000/v1/dictation')
    const headers = init?.headers as Record<string, string>
    expect(headers['x-organization-id']).toBe('org_1')
    expect(headers['x-user-id']).toBe('user_1')
    const body = JSON.parse(String(init?.body))
    expect(body).toMatchObject({
      format: 'webm',
      duration_ms: 4200,
      locale: 'de',
      context: 'Kurz vorweg:',
      previous: 'erstens die Fenster',
      polish: true,
    })
    expect(body).not.toHaveProperty('language')
    expect(Buffer.from(body.audio_base64, 'base64')).toHaveLength(16)
  })

  test('silence comes back as empty text, not an error', async () => {
    fetchMock.mockResolvedValue(backendReply({ text: '', error: null }))
    await expect(transcribeDictation(session, { audio: webm(), durationMs: 900, locale: null })).resolves.toEqual({
      text: '',
      transcript: '',
      polished: false,
    })
  })

  test('refuses an oversized or unknown recording before calling the backend', async () => {
    const large = new Blob([new Uint8Array(MAX_DICTATION_AUDIO_BYTES + 1)], { type: 'audio/webm' })
    await expect(transcribeDictation(session, { audio: large, durationMs: null, locale: null })).rejects.toMatchObject(
      { status: 413 },
    )
    const wav = new Blob([new Uint8Array(8)], { type: 'audio/wav' })
    await expect(transcribeDictation(session, { audio: wav, durationMs: null, locale: null })).rejects.toMatchObject({
      status: 400,
    })
    const empty = new Blob([], { type: 'audio/webm' })
    await expect(transcribeDictation(session, { audio: empty, durationMs: null, locale: null })).rejects.toMatchObject(
      { status: 400 },
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test.each([
    ['transcription_failed', 502],
    ['transcription_not_configured', 503],
    ['audio_too_large', 413],
    ['audio_invalid', 400],
  ])('the backend code %s fails open as HTTP %i', async (code, status) => {
    fetchMock.mockResolvedValue(backendReply({ text: '', error: code }))
    await expect(transcribeDictation(session, { audio: webm(), durationMs: 1000, locale: 'en' })).rejects.toMatchObject(
      { status },
    )
  })

  test('an unreachable or broken backend is an upstream error', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    await expect(transcribeDictation(session, { audio: webm(), durationMs: 1000, locale: 'en' })).rejects.toMatchObject(
      { status: 502 },
    )
    fetchMock.mockResolvedValueOnce(backendReply({ detail: 'boom' }, 500))
    await expect(transcribeDictation(session, { audio: webm(), durationMs: 1000, locale: 'en' })).rejects.toMatchObject(
      { status: 502 },
    )
  })
})

describe('dictation_used', () => {
  test.each([
    [null, undefined],
    [0, 'lt10'],
    [9_999, 'lt10'],
    [10_000, '10to60'],
    [60_000, '10to60'],
    [60_001, '60to300'],
    [300_000, '60to300'],
    [300_001, 'gt300'],
  ])('a recording of %s ms is bucketed as %s', (durationMs, bucket) => {
    expect(dictationSecondsBucket(durationMs)).toBe(bucket)
  })

  test('is sent once a recording was transcribed, with the bucket and never the words', async () => {
    fetchMock.mockResolvedValue(backendReply({ text: 'Prüf das Stiegenhaus.', polished: true }))

    await transcribeDictation(session, { audio: webm(), durationMs: 25_000, locale: 'de' })

    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(captureServer).toHaveBeenCalledWith({
      event: 'dictation_used',
      distinctId: 'user_1',
      organizationId: 'org_1',
      properties: { seconds_bucket: '10to60', empty: false, polished: true, part: 0, last: true },
    })
    expect(JSON.stringify(captureServer.mock.calls)).not.toContain('Stiegenhaus')
  })

  test('is sent without a bucket when the client reported no duration', async () => {
    fetchMock.mockResolvedValue(backendReply({ text: '' }))

    await transcribeDictation(session, { audio: webm(), durationMs: null, locale: null })

    expect(captureServer.mock.calls[0][0].properties).toEqual({ seconds_bucket: undefined, empty: true, polished: false, part: 0, last: true })
  })

  test('is not sent when the transcription failed', async () => {
    fetchMock.mockResolvedValue(backendReply({ error: 'audio_invalid' }))

    await expect(transcribeDictation(session, { audio: webm(), durationMs: 3_000, locale: null })).rejects.toBeDefined()

    expect(captureServer).not.toHaveBeenCalled()
  })
})
