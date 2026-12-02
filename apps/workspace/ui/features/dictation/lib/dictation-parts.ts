import type { DictationOutcome } from './client'

export const PART_MIN_MS = 30_000
export const PART_MAX_MS = 90_000
export const PAUSE_MS = 350
export const PAUSE_SHARE_OF_PEAK = 0.2
export const CONTEXT_CHARS = 1500

export interface PartRequest {
  audio: Blob
  durationMs: number
  context: string
  part: number
}

export type PartTranscriber = (request: PartRequest, signal: AbortSignal) => Promise<DictationOutcome>

export interface PartBoundaryInput {
  partMs: number
  quietMs: number
  meterTrusted: boolean
}

export function isPartBoundary({ partMs, quietMs, meterTrusted }: PartBoundaryInput): boolean {
  if (partMs >= PART_MAX_MS) return true
  if (!meterTrusted || partMs < PART_MIN_MS) return false
  return quietMs >= PAUSE_MS
}

export function isQuiet(level: number, partPeak: number, silenceRms: number): boolean {
  return level < Math.max(silenceRms, partPeak * PAUSE_SHARE_OF_PEAK)
}

const LIST_LINE = /(^|\n)- [^\n]*$/

export function joinParts(parts: readonly string[]): string {
  let joined = ''
  for (const part of parts) {
    const text = part.trim()
    if (!text) continue
    if (!joined) joined = text
    else joined += (text.startsWith('- ') || LIST_LINE.test(joined) ? '\n' : ' ') + text
  }
  return joined
}

function contextOf(before: string, parts: readonly string[]): string {
  const written = joinParts(parts)
  const joined = before && written ? `${before.trimEnd()} ${written}` : before || written
  return joined.slice(-CONTEXT_CHARS)
}

interface Part {
  index: number
  audio: Blob
  durationMs: number
  outcome: Promise<DictationOutcome>
}

export interface DictationParts {
  add: (audio: Blob, durationMs: number, heardSpeech: boolean) => void
  finish: (audio: Blob, totalMs: number, signal?: AbortSignal) => Promise<DictationOutcome>
  abort: () => void
}

export function startDictationParts(transcribe: PartTranscriber, readBefore: () => string): DictationParts {
  const controller = new AbortController()
  const parts: Part[] = []
  const texts: string[] = []
  let before: string | null = null
  let chain: Promise<unknown> = Promise.resolve()
  let closedMs = 0

  const send = (index: number, audio: Blob, durationMs: number): Promise<DictationOutcome> => {
    if (before === null) before = readBefore()
    return transcribe({ audio, durationMs, context: contextOf(before, texts.slice(0, index)), part: index }, controller.signal)
  }

  const queue = (audio: Blob, durationMs: number) => {
    const index = parts.length
    const outcome = chain.then(() => send(index, audio, durationMs))
    const settled = outcome.then((result) => {
      if (result.ok) texts[index] = result.text
      return result
    })
    chain = settled
    parts.push({ index, audio, durationMs, outcome: settled })
  }

  return {
    add: (audio, durationMs, heardSpeech) => {
      closedMs += durationMs
      if (heardSpeech && audio.size > 0) queue(audio, durationMs)
    },
    finish: async (audio, totalMs, signal) => {
      signal?.addEventListener('abort', () => controller.abort(), { once: true })
      if (audio.size > 0) queue(audio, Math.max(0, totalMs - closedMs))
      for (const part of parts) {
        let result = await part.outcome
        if (!result.ok && !controller.signal.aborted) {
          result = await send(part.index, part.audio, part.durationMs)
          if (result.ok) texts[part.index] = result.text
        }
        if (!result.ok) return result
      }
      return { ok: true, text: joinParts(parts.map((part) => texts[part.index] ?? '')) }
    },
    abort: () => controller.abort(),
  }
}
