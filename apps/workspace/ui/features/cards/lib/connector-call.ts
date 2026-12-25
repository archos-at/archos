import { z } from 'zod'
import { connectorCallSchema, connectorIdParams } from '@/lib/connectors/wire'
import type { ProposedChangeResult, ProposedChangeStatus } from '@/lib/proposals/types'
import { truncateGraphemes } from '@/lib/text/graphemes'
import { holdsHidden } from './hidden-characters'

export interface ProposedConnectorCall {
  connectorId: string
  tool: string
  arguments: Record<string, unknown>
}

const callInputSchema = z.object({ params: connectorIdParams, body: connectorCallSchema })

export function connectorCallOf(input: Record<string, unknown>): ProposedConnectorCall | null {
  const parsed = callInputSchema.safeParse(input)
  if (!parsed.success) return null
  const { params, body } = parsed.data
  return { connectorId: params.id, tool: body.tool, arguments: body.arguments ?? {} }
}

export const LONG_ARGUMENT = 600
const ARGUMENT_PREVIEW = 240

function previewOf(text: string): string {
  const start = truncateGraphemes(text, ARGUMENT_PREVIEW)
  const lastBreak = start.search(/\s\S*$/)
  return `${(lastBreak > ARGUMENT_PREVIEW / 2 ? start.slice(0, lastBreak) : start).trimEnd()} …`
}

export interface ConnectorArgument {
  key: string
  value: unknown
  length: number
  preview: string | null
  hidden: boolean
}

export function connectorArguments(values: Record<string, unknown>): ConnectorArgument[] {
  return Object.entries(values).map(([key, value]) => {
    const text = typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
    const preview = text.length > LONG_ARGUMENT ? previewOf(text) : null
    return { key, value, length: text.length, preview, hidden: holdsHidden({ [key]: value }) }
  })
}

const CONNECTOR_FAILURES = [
  'connector-refused',
  'connector-gone',
  'connector-tool-gone',
  'connector-misfit',
  'connector-address',
  'connector-signed-out',
  'connector-unreachable',
  'connector-chat-not-own',
  'connector-switched-off',
  'connector-blocked',
  'connector-paused',
  'connector-other-call',
] as const
export type ConnectorFailure = (typeof CONNECTOR_FAILURES)[number]

export function withFailuresWorded(
  results: readonly ProposedChangeResult[] | null,
  worded: (failure: ConnectorFailure, said: string | undefined) => string
): ProposedChangeResult[] {
  return (results ?? []).map((result) => {
    const failure = CONNECTOR_FAILURES.find((known) => known === result.reasonCode)
    return failure ? { ...result, reason: worded(failure, result.answer) } : result
  })
}

/** What the service answered, on a proposal that ran. */
export function connectorAnswersOf(results: readonly ProposedChangeResult[] | null): string[] {
  return (results ?? []).flatMap(({ ok, answer }) => (ok && answer?.trim() ? [answer] : []))
}

export const endingOf = (status: ProposedChangeStatus): 'declined' | 'failed' | 'done' =>
  status === 'dismissed' ? 'declined' : status === 'failed' ? 'failed' : 'done'
