import { isRecord } from './json-record'

const SAID_IN_THE_TEXT = new Set(['text', 'licensedText'])

/** A door answer quotes each passage in `result` and in its `sources`; printed back whole, it stands once. */
export function saidOnce(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(saidOnce)
  if (!isRecord(value)) return value
  const { result, sources } = value
  if (typeof result !== 'string' || !Array.isArray(sources)) return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, saidOnce(held)]))
  return {
    ...value,
    sources: sources.map((source) => (isRecord(source) ? Object.fromEntries(Object.entries(source).filter(([key]) => !SAID_IN_THE_TEXT.has(key))) : source)),
  }
}
