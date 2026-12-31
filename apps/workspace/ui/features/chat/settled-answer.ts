import type { ChatMessage } from '@/features/chat/types'
import { plainTextOf } from '@/features/documents/pages/lib/page-syntax'
import type { SettledAnswer } from '@/lib/features/offers'
import { TASK_CREATE_OPERATION, TASK_UPDATE_OPERATION } from '@/features/cards/components/task-proposal'
import { pageTree } from '@/lib/text/page-tree'

type Answer = Pick<
  ChatMessage,
  'messageType' | 'isStreaming' | 'confidencePending' | 'failed' | 'stopped' | 'interrupted' | 'erasedAt' | 'sourceDeletedAt' | 'content' | 'cards' | 'citations' | 'answerMeta' | 'answerConfidence'
>

const SETS_UP_AN_AUTOMATION: ReadonlySet<string> = new Set([TASK_CREATE_OPERATION, TASK_UPDATE_OPERATION])

/** What the answer holds once nothing more arrives; undefined while it does, and for one that never came to its end. */
export function settledAnswer(
  message: Answer,
  projectId: string | null | undefined,
  { inRun = false }: { inRun?: boolean } = {}
): SettledAnswer | undefined {
  if (message.messageType !== 'agent_response' || message.isStreaming || message.confidencePending) return undefined
  if (message.failed || message.stopped || message.interrupted || message.erasedAt || message.sourceDeletedAt) return undefined
  return {
    inProject: Boolean(projectId),
    kind: message.answerMeta?.kind,
    length: message.content.trim().length,
    cards: new Set((message.cards ?? []).flatMap((card) => (card ? [card.type] : []))),
    ofAutomation: inRun || (message.cards ?? []).some((card) => card?.type === 'operation_proposal' && SETS_UP_AN_AUTOMATION.has(card.operation)),
    countedOnPlan: (message.cards ?? []).some((card) => card?.type === 'look' && Boolean(card.counts?.length) && /\.pdf$/i.test(card.document.name)),
    cites: new Set((message.citations ?? []).flatMap(({ kind }) => (kind ? [kind] : []))),
    confidence: message.answerConfidence,
  }
}

const CITATION_NUMBERS = /\s*\[\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*\]/g

/** The answer in a sentence or two, for handing it to a person: its own summary, else its first paragraph. */
export function answerInShort({ answerMeta, content }: Pick<ChatMessage, 'answerMeta' | 'content'>): string {
  if (answerMeta?.summary) return answerMeta.summary
  const first = pageTree(content).tree.children.find((block) => block.type === 'paragraph')
  return first ? plainTextOf(first).replace(CITATION_NUMBERS, '').trim() : content.trim()
}
