import { describe, expect, test, vi } from 'vitest'
import type { DictationOutcome } from './client'
import {
  CONTEXT_CHARS,
  PART_MAX_MS,
  PART_MIN_MS,
  PAUSE_MS,
  isPartBoundary,
  isQuiet,
  joinParts,
  startDictationParts,
  type PartRequest,
} from './dictation-parts'

const audio = (bytes = 8) => new Blob([new Uint8Array(bytes)])

describe('where a part ends', () => {
  test('at a pause once the part is long enough', () => {
    expect(isPartBoundary({ partMs: PART_MIN_MS, quietMs: PAUSE_MS, meterTrusted: true })).toBe(true)
    expect(isPartBoundary({ partMs: PART_MIN_MS - 1, quietMs: 5000, meterTrusted: true })).toBe(false)
    expect(isPartBoundary({ partMs: PART_MIN_MS, quietMs: PAUSE_MS - 1, meterTrusted: true })).toBe(false)
  })

  test('at the longest part even mid-sentence, and only there without a meter', () => {
    expect(isPartBoundary({ partMs: PART_MAX_MS, quietMs: 0, meterTrusted: true })).toBe(true)
    expect(isPartBoundary({ partMs: PART_MAX_MS - 1, quietMs: 5000, meterTrusted: false })).toBe(false)
    expect(isPartBoundary({ partMs: PART_MAX_MS, quietMs: 0, meterTrusted: false })).toBe(true)
  })

  test('a pause is quiet against the part’s own loudness, never below silence', () => {
    expect(isQuiet(0.02, 0.2, 0.01)).toBe(true)
    expect(isQuiet(0.05, 0.2, 0.01)).toBe(false)
    expect(isQuiet(0.009, 0.02, 0.01)).toBe(true)
  })
})

describe('joinParts', () => {
  test('joins the plain transcripts with a space and drops empty ones', () => {
    expect(joinParts(['Erstens.', '', ' Zweitens. '])).toBe('Erstens. Zweitens.')
  })
})

const said = (transcript: string, text = transcript): DictationOutcome => ({ ok: true, text, transcript })

function harness(replies: DictationOutcome[][]) {
  const requests: PartRequest[] = []
  const transcribe = vi.fn(async (request: PartRequest) => {
    requests.push(request)
    return replies[request.part]?.shift() ?? { ok: false as const, reason: 'failed' as const }
  })
  const readBefore = vi.fn(() => 'Vorweg:')
  return { requests, transcribe, readBefore, parts: startDictationParts(transcribe, readBefore) }
}

describe('startDictationParts', () => {
  test('earlier parts are only transcribed, and the last one writes the whole dictation up after the draft', async () => {
    const { parts, requests } = harness([[said('erstens fenster')], [said('zweitens dach', 'Erstens:\n- Fenster\n- Dach')]])

    parts.add(audio(), 12_000, true)
    const outcome = await parts.finish(audio(), 20_000)

    expect(outcome).toEqual({ ok: true, text: 'Erstens:\n- Fenster\n- Dach', transcript: 'zweitens dach' })
    expect(requests.map(({ part, polish, context, previous, durationMs }) => ({ part, polish, context, previous, durationMs }))).toEqual([
      { part: 0, polish: false, context: undefined, previous: undefined, durationMs: 12_000 },
      { part: 1, polish: true, context: 'Vorweg:', previous: 'erstens fenster', durationMs: 8_000 },
    ])
  })

  test('parts are sent as they close, without waiting for each other', async () => {
    const { parts, transcribe } = harness([[said('a')], [said('b')], [said('c')]])
    parts.add(audio(), 12_000, true)
    parts.add(audio(), 12_000, true)
    expect(transcribe).toHaveBeenCalledTimes(2)
    await parts.finish(audio(), 30_000)
  })

  test('a silent part is never sent', async () => {
    const { parts, requests } = harness([[said('Nur das.')]])
    parts.add(audio(), 12_000, false)
    expect(await parts.finish(audio(), 20_000)).toEqual(said('Nur das.'))
    expect(requests).toHaveLength(1)
    expect(requests[0].previous).toBe('')
  })

  test('a failed part is tried once more at the end, and a second failure fails the dictation', async () => {
    const retried = harness([[{ ok: false, reason: 'failed' }, said('eins')], [said('zwei', 'Eins, zwei.')]])
    retried.parts.add(audio(), 12_000, true)
    expect(await retried.parts.finish(audio(), 20_000)).toEqual(said('zwei', 'Eins, zwei.'))
    expect(retried.requests.at(-1)?.previous).toBe('eins')

    const lost = harness([[{ ok: false, reason: 'rateLimited' }, { ok: false, reason: 'rateLimited' }], [said('zwei')]])
    lost.parts.add(audio(), 12_000, true)
    expect(await lost.parts.finish(audio(), 20_000)).toEqual({ ok: false, reason: 'rateLimited' })
  })

  test('the context is the tail the backend accepts', async () => {
    const { parts, requests, readBefore } = harness([[said('Ende.')]])
    readBefore.mockReturnValue('x'.repeat(CONTEXT_CHARS * 2))
    await parts.finish(audio(), 5_000)
    expect(requests[0].context).toHaveLength(CONTEXT_CHARS)
  })

  test('abort hands every request a cancelled signal', async () => {
    const signals: AbortSignal[] = []
    const parts = startDictationParts(async (_request, signal) => {
      signals.push(signal)
      return said('x')
    }, () => '')
    parts.add(audio(), 12_000, true)
    await Promise.resolve()
    parts.abort()
    expect(signals.every((signal) => signal.aborted)).toBe(true)
  })
})
