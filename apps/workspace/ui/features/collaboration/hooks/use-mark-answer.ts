'use client'

import { replyToAnnotation, updateAnnotation, type AnnotationFetch } from '@/lib/annotations/client'
import type { AnnotationView, MarkMention } from '@/lib/annotations/types'
import type { InboxItemView } from '@/lib/inbox/types'
import { isAgentMentionId } from '@/lib/mentions/types'
import type { ComposerSend } from '@/features/documents/review-links'

export interface InboxMarkClient {
  reply: typeof replyToAnnotation
  update: typeof updateAnnotation
}

export const OUTLIVES_THE_PAGE: AnnotationFetch = (path, init) => fetch(path, { ...init, keepalive: true })

export const MARK_CLIENT: InboxMarkClient = {
  reply: replyToAnnotation,
  update: (documentId, annotationId, input) => updateAnnotation(documentId, annotationId, input, { run: OUTLIVES_THE_PAGE }),
}

export interface MarkReplySent {
  annotation: AnnotationView
  kept: readonly MarkMention[]
  untold: string[]
  wake: string | undefined
}

export async function replyOnMark(
  markClient: InboxMarkClient,
  documentId: string,
  markId: string,
  body: string,
  { piloti: asksAgent, mentions }: ComposerSend,
): Promise<MarkReplySent> {
  const { annotation, replyId, wake } = await markClient.reply(documentId, markId, {
    body: body.trim(),
    ...(asksAgent ? { addressesAgent: true } : {}),
    ...(mentions.length > 0 ? { mentions } : {}),
  })
  const kept = annotation.replies.find((reply) => reply.id === replyId)?.mentions ?? []
  const keptIds = new Set(kept.map((mention) => mention.targetId))
  const untold = mentions.filter((mention) => !isAgentMentionId(mention.targetId) && !keptIds.has(mention.targetId)).map((mention) => mention.display)
  return { annotation, kept, untold, wake }
}

export function wakesAgent(item: InboxItemView): boolean {
  return item.pilotiWakes === true
}
