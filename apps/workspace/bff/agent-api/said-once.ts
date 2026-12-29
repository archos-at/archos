import { isServerPath } from '@/lib/file-server/wire'
import { isRecord } from './json-record'

const SAID_IN_THE_TEXT = new Set(['text', 'licensedText'])

const words = (text: string): string => text.replace(/^>[ \t]?/gm, '').replace(/\s+/g, ' ').trim()

const quotedIn = (result: string): ReadonlySet<string> => new Set((result.match(/(?:^>.*(?:\n|$))+/gm) ?? []).map(words))

const SERVER_ROWS = ['files', 'entries'] as const

const areServerRows = (rows: unknown): boolean => Array.isArray(rows) && rows.every((row) => isRecord(row) && typeof row.path === 'string' && isServerPath(row.path))

/** What `Promise.allSettled` wraps its outcomes in says nothing the outcome does not say. */
function outcomeOf(value: unknown): unknown {
  if (!isRecord(value)) return value
  if (value.status === 'fulfilled' && 'value' in value) return value.value
  return value.status === 'rejected' && 'reason' in value ? { refused: value.reason } : value
}

/** A door answer quotes passages in `result` and holds them in its `sources`; printed back whole, a quoted one stands once. */
export function saidOnce(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((each) => saidOnce(outcomeOf(each)))
  if (!isRecord(value)) return value
  const { result, sources } = value
  if (typeof result === 'string' && SERVER_ROWS.some((key) => areServerRows(value[key]))) return { result }
  if (typeof result !== 'string' || !Array.isArray(sources)) return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, saidOnce(held)]))
  const quoted = quotedIn(result)
  const stands = (key: string, held: unknown): boolean => SAID_IN_THE_TEXT.has(key) && typeof held === 'string' && quoted.has(words(held))
  return {
    ...value,
    sources: sources.map((source) => (isRecord(source) ? Object.fromEntries(Object.entries(source).filter(([key, held]) => !stands(key, held))) : source)),
  }
}
