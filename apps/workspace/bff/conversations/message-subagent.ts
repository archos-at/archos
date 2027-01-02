import { isRecord } from '@/lib/agent-api/json-record'
import { cappedText } from './metadata-values'

/** What a subagent was asked, and what it reported beyond its one sentence. */
export interface StoredSubagent {
  brief?: string
  report?: string
}

const MAX_SUBAGENT_BRIEF_CHARS = 2000
const MAX_SUBAGENT_REPORT_CHARS = 6000

export function sanitizeSubagent(input: unknown): StoredSubagent | undefined {
  if (!isRecord(input)) return undefined
  const brief = cappedText(input.brief, MAX_SUBAGENT_BRIEF_CHARS)
  const report = cappedText(input.report, MAX_SUBAGENT_REPORT_CHARS)
  return brief || report ? { ...(brief && { brief }), ...(report && { report }) } : undefined
}
