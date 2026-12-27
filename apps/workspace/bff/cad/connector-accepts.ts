import { isRecord } from '@/lib/agent-api/json-record'

export const FIELDS_SENT_WHEN_ACCEPTED: Readonly<Record<string, readonly string[]>> = { show: ['bringsIntoView'] }

export function inputItReads(kind: string, input: unknown, accepts: readonly string[]): unknown {
  const named = FIELDS_SENT_WHEN_ACCEPTED[kind]
  if (!named || !isRecord(input)) return input
  return Object.fromEntries(Object.entries(input).filter(([field]) => !named.includes(field) || accepts.includes(`${kind}.${field}`)))
}
