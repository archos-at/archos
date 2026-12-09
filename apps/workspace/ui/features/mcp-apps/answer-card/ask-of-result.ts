import { z } from 'zod'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { ASK_STATES, isTerminalAskState, type AskState } from '@/lib/agent-asks/ask-wire'
import { SOURCE_KINDS } from '@/shared/vocabularies.generated'

const sourceSchema = z.object({
  documentId: z.string(),
  name: z.string(),
  number: z.number().int().optional(),
  page: z.number().int().optional(),
  clause: z.string().optional(),
  kind: z.enum(SOURCE_KINDS).catch('project'),
  url: z.string(),
  citation: z.string(),
  excerpt: z.string().optional(),
})

const askSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  state: z.enum(ASK_STATES),
  reason: z.string().nullable().catch(null),
  url: z.string().optional(),
  answer: z
    .object({
      text: z.string(),
      sources: z.array(sourceSchema).optional(),
      confidence: z
        .object({
          level: z.enum(['low', 'medium', 'high']),
          reason: z.string().optional(),
          cappedReason: z.string().optional(),
        })
        .optional(),
    })
    .nullable(),
  documents: z.array(z.object({ documentId: z.string(), name: z.string() })).catch([]),
})

export type CardAsk = z.infer<typeof askSchema>
export type CardSource = z.infer<typeof sourceSchema>

export function askOfResult(result: Partial<Pick<CallToolResult, 'structuredContent' | 'isError'>> | null | undefined): CardAsk | null {
  if (!result || result.isError) return null
  const parsed = askSchema.safeParse(result.structuredContent)
  return parsed.success ? parsed.data : null
}

export const isSettled = (state: AskState): boolean => isTerminalAskState(state)

export const isOpenable = (url: string | undefined): url is string => !!url && /^https?:\/\//i.test(url)
