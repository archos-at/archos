'use client'

import { useState } from 'react'

import { AnnotationRequestError, replyToAnnotation, updateAnnotation, type AnnotationFetch } from '@/lib/annotations/client'
import type { AnnotationView, MarkMention } from '@/lib/annotations/types'
import type { InboxItemView } from '@/lib/inbox/types'
import { isAgentMentionId } from '@/lib/mentions/types'
import type { ComposerSend } from '@/features/documents/review-links'
import { useUndoableArchive } from '@/hooks/use-undoable-archive'

export interface InboxMarkClient {
  reply: typeof replyToAnnotation
  update: typeof updateAnnotation
}

const OUTLIVES_THE_PAGE: AnnotationFetch = (path, init) => fetch(path, { ...init, keepalive: true })

export const MARK_CLIENT: InboxMarkClient = {
  reply: replyToAnnotation,
  update: (documentId, annotationId, input) => updateAnnotation(documentId, annotationId, input, { run: OUTLIVES_THE_PAGE }),
}

export type MarkOutcome = 'sent' | 'sentAgentNotAsked' | 'resolved' | 'conflict' | 'failed'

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

export interface UseMarkAnswerOptions {
  item: InboxItemView
  markRow: boolean
  markClient?: InboxMarkClient
  onOpen?: (item: InboxItemView) => void
}

export function useMarkAnswer({ item, markRow, markClient = MARK_CLIENT, onOpen }: UseMarkAnswerOptions) {
  const resolved = item.state === 'resolved'
  const archived = item.archived
  const markOpen = markRow && item.answerIn !== null && item.actionable && !resolved && !archived
  const answerHere = markOpen && item.answerIn === 'row'
  const answerInReview = markOpen && item.answerIn === 'review'
  const canResolveMark = answerHere && item.type === 'annotation.assigned_to_you'
  const [replying, setReplying] = useState(false)
  const [markBusy, setMarkBusy] = useState(false)
  const [markOutcome, setMarkOutcome] = useState<MarkOutcome | null>(null)
  const [untold, setUntold] = useState<string[]>([])

  const sendReply = async (body: string, send: ComposerSend): Promise<readonly MarkMention[] | void> => {
    if (!answerHere || !item.anchorId) return
    setMarkBusy(true)
    setMarkOutcome(null)
    try {
      const sent = await replyOnMark(markClient, item.resourceId, item.anchorId, body, send)
      setUntold(sent.untold)
      setReplying(false)
      setMarkOutcome(sent.wake === 'off' ? 'sentAgentNotAsked' : 'sent')
      onOpen?.(item)
      return sent.kept
    } finally {
      setMarkBusy(false)
    }
  }

  const sendResolve = async (anchorId: string): Promise<void> => {
    setMarkBusy(true)
    try {
      await markClient.update(item.resourceId, anchorId, { status: 'resolved', expectedStatus: 'open' })
    } catch (error) {
      setMarkOutcome(error instanceof AnnotationRequestError && error.status === 409 ? 'conflict' : 'failed')
    } finally {
      setMarkBusy(false)
    }
  }
  const resolveLater = useUndoableArchive(sendResolve)
  const resolveHeld = item.anchorId !== null && resolveLater.pendingIds.has(item.anchorId)

  const resolveMark = (): void => {
    if (!canResolveMark || !item.anchorId || markBusy) return
    setMarkOutcome('resolved')
    resolveLater.request(item.anchorId)
  }

  const undoResolve = (): void => {
    if (!item.anchorId) return
    resolveLater.undo(item.anchorId)
    setMarkOutcome(null)
  }

  const offerUndo = resolveHeld && !markBusy && markOutcome === 'resolved'

  return {
    answerHere,
    answerInReview,
    canResolveMark,
    replying,
    setReplying,
    markBusy,
    markOutcome,
    setMarkOutcome,
    untold,
    sendReply,
    resolveMark,
    undoResolve,
    offerUndo,
  }
}
