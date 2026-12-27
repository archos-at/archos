import { AGENT_KINDS } from '@/lib/agent-kind'
import { isRecord } from './json-record'

export const EVIDENCE_KEY = 'evidence'

export const MAX_EVIDENCE_CHARS = 12_000

const EMPTY_LIST = '[]'

const WRITTEN_BY_AN_AGENT: Readonly<Record<string, readonly string[]>> = {
  role: ['assistant'],
  authoredby: AGENT_KINDS,
  authorkind: AGENT_KINDS,
}

const isAgentWritten = (value: unknown): boolean =>
  isRecord(value) &&
  Object.entries(value).some(
    ([key, item]) => typeof item === 'string' && WRITTEN_BY_AN_AGENT[key.toLowerCase()]?.includes(item.trim().toLowerCase()),
  )

function withoutAgentWritten(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((item) => !isAgentWritten(item)).map(withoutAgentWritten)
  if (!isRecord(value)) return value
  const kept = Object.entries(value).filter(([, item]) => !isAgentWritten(item))
  return Object.fromEntries(kept.map(([key, item]) => [key, withoutAgentWritten(item)]))
}

export function evidenceOf(body: unknown): string | undefined {
  if ((!isRecord(body) && !Array.isArray(body)) || isAgentWritten(body)) return undefined
  if (Array.isArray(body) && body.length === 0) return EMPTY_LIST
  const kept = withoutAgentWritten(body)
  return Object.keys(kept as object).length === 0 ? undefined : JSON.stringify(kept).slice(0, MAX_EVIDENCE_CHARS)
}
