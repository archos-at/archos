import type { DictationOutcome } from './client'

export const PART_MIN_MS = 10_000
export const PART_MAX_MS = 25_000
export const PAUSE_MS = 350
export const PAUSE_SHARE_OF_PEAK = 0.2
export const CONTEXT_CHARS = 1500

export interface PartRequest {
  audio: Blob
  durationMs: number
  part: number
  polish: boolean
  context?: string
  previous?: string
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

export function joinParts(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ')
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
  let closedMs = 0

  const transcribeOnly = (index: number, audio: Blob, durationMs: number) =>
    transcribe({ audio, durationMs, part: index, polish: false }, controller.signal)

  const earlierTranscripts = async (): Promise<string[] | DictationOutcome> => {
    const transcripts: string[] = []
    for (const part of parts) {
      let result = await part.outcome
      if (!result.ok && !controller.signal.aborted) result = await transcribeOnly(part.index, part.audio, part.durationMs)
      if (!result.ok) return result
      transcripts.push(result.transcript)
    }
    return transcripts
  }

  return {
    add: (audio, durationMs, heardSpeech) => {
      closedMs += durationMs
      if (!heardSpeech || audio.size === 0) return
      const index = parts.length
      parts.push({ index, audio, durationMs, outcome: transcribeOnly(index, audio, durationMs) })
    },
    finish: async (audio, totalMs, signal) => {
      signal?.addEventListener('abort', () => controller.abort(), { once: true })
      const earlier = await earlierTranscripts()
      if (!Array.isArray(earlier)) return earlier
      const previous = joinParts(earlier)
      if (audio.size === 0) return { ok: true, text: previous, transcript: '' }
      return transcribe(
        {
          audio,
          durationMs: Math.max(0, totalMs - closedMs),
          part: parts.length,
          polish: true,
          context: readBefore().slice(-CONTEXT_CHARS),
          previous,
        },
        controller.signal,
      )
    },
    abort: () => controller.abort(),
  }
}
