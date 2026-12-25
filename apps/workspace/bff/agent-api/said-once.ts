import { isRecord } from './json-record'

const SAID_IN_THE_TEXT = new Set(['text', 'licensedText'])

const words = (text: string): string => text.replace(/^>[ \t]?/gm, '').replace(/\s+/g, ' ').trim()

const quotedIn = (result: string): ReadonlySet<string> => new Set((result.match(/(?:^>.*(?:\n|$))+/gm) ?? []).map(words))

/** A door answer quotes passages in `result` and holds them in its `sources`; printed back whole, a quoted one stands once. */
export function saidOnce(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(saidOnce)
  if (!isRecord(value)) return value
  const { result, sources } = value
  if (typeof result !== 'string' || !Array.isArray(sources)) return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, saidOnce(held)]))
  const quoted = quotedIn(result)
  const stands = (key: string, held: unknown): boolean => SAID_IN_THE_TEXT.has(key) && typeof held === 'string' && quoted.has(words(held))
  return {
    ...value,
    sources: sources.map((source) => (isRecord(source) ? Object.fromEntries(Object.entries(source).filter(([key, held]) => !stands(key, held))) : source)),
  }
}
