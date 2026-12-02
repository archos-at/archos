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
  test('joins sentences with a space and lists by line', () => {
    expect(joinParts(['Erstens.', '', 'Zweitens.'])).toBe('Erstens. Zweitens.')
    expect(joinParts(['Drei Punkte:', '- Fenster\n- Dach', '- Keller'])).toBe('Drei Punkte:\n- Fenster\n- Dach\n- Keller')
    expect(joinParts(['- Fenster', 'Und dann noch was.'])).toBe('- Fenster\nUnd dann noch was.')
  })
})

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
  test('each part continues the draft and the parts before it, and the last one closes the text', async () => {
    const { parts, requests, readBefore } = harness([[{ ok: true, text: 'Eins.' }], [{ ok: true, text: 'Zwei.' }]])

    parts.add(audio(), 40_000, true)
    const outcome = await parts.finish(audio(), 55_000)

    expect(outcome).toEqual({ ok: true, text: 'Eins. Zwei.' })
    expect(requests.map(({ part, context, durationMs }) => ({ part, context, durationMs }))).toEqual([
      { part: 0, context: 'Vorweg:', durationMs: 40_000 },
      { part: 1, context: 'Vorweg: Eins.', durationMs: 15_000 },
    ])
    expect(readBefore).toHaveBeenCalledTimes(1)
  })

  test('a silent part is never sent', async () => {
    const { parts, requests } = harness([[{ ok: true, text: 'Nur das.' }]])
    parts.add(audio(), 40_000, false)
    expect(await parts.finish(audio(), 50_000)).toEqual({ ok: true, text: 'Nur das.' })
    expect(requests).toHaveLength(1)
  })

  test('a failed part is tried once more at the end, and a second failure fails the dictation', async () => {
    const retried = harness([[{ ok: false, reason: 'failed' }, { ok: true, text: 'Eins.' }], [{ ok: true, text: 'Zwei.' }]])
    retried.parts.add(audio(), 40_000, true)
    expect(await retried.parts.finish(audio(), 50_000)).toEqual({ ok: true, text: 'Eins. Zwei.' })

    const lost = harness([[{ ok: false, reason: 'rateLimited' }, { ok: false, reason: 'rateLimited' }], [{ ok: true, text: 'Zwei.' }]])
    lost.parts.add(audio(), 40_000, true)
    expect(await lost.parts.finish(audio(), 50_000)).toEqual({ ok: false, reason: 'rateLimited' })
  })

  test('the context is the tail the backend accepts', async () => {
    const { parts, requests } = harness([[{ ok: true, text: 'x'.repeat(CONTEXT_CHARS * 2) }], [{ ok: true, text: 'Ende.' }]])
    parts.add(audio(), 40_000, true)
    await parts.finish(audio(), 50_000)
    expect(requests[1].context).toHaveLength(CONTEXT_CHARS)
  })

  test('abort hands every request a cancelled signal', async () => {
    const signals: AbortSignal[] = []
    const parts = startDictationParts(async (_request, signal) => {
      signals.push(signal)
      return { ok: true, text: 'x' }
    }, () => '')
    parts.add(audio(), 40_000, true)
    await Promise.resolve()
    parts.abort()
    expect(signals.every((signal) => signal.aborted)).toBe(true)
  })
})
