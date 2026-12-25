'use client'

import { useCallback } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { getConversationsClient } from '../lib/conversations-client-access'
import { mapServerMessagesToChatMessages } from '../lib/server-message-mapper'
import { openApprovalIn, type OpenApproval } from '../lib/turn-selectors'
import { useChatStore } from '../store'
import type { RespondToInteraction } from '../stores/interaction-store'

export interface ApprovalInChat extends OpenApproval {
  /** Sends the work on with the words the chat keeps of the decision. */
  goOn: (words: string) => void
  /** Sends it on where the server's chat waits for it too; false when the server could not be asked. */
  goOnIfStillWaiting: (words: string) => Promise<boolean>
}

const NOTHING_RUNS = { turns: {}, resumableTurn: null, isRecoveryPending: false }

async function waitsOnServer(conversationId: string, { messageId, stalledOn }: OpenApproval): Promise<boolean> {
  const client = await getConversationsClient()
  const messages = mapServerMessagesToChatMessages(await client.listMessages(conversationId))
  if (!messages.some((message) => message.id === messageId)) return true
  const open = openApprovalIn({ currentConversation: { id: conversationId, messages }, ...NOTHING_RUNS })
  return open?.messageId === messageId && (open.stalledOn === null || stalledOn !== null)
}

const stillOpen = ({ messageId, stalledOn }: OpenApproval): boolean => {
  const now = openApprovalIn(useChatStore.getState())
  return now?.messageId === messageId && now.stalledOn === stalledOn
}

/** The approval this person has to give before the chat goes on. */
export function useOpenApproval(viewerId: string | null | undefined, respond: RespondToInteraction): ApprovalInChat | null {
  const conversationId = useChatStore((state) => state.currentConversation?.id)
  const open = useChatStore(useShallow(openApprovalIn))

  const goOn = useCallback(
    (words: string): void => {
      if (open) respond(words, { turnId: open.messageId, interactionId: open.interactionId, input: 'text' })
    },
    [open, respond]
  )

  const goOnIfStillWaiting = useCallback(
    async (words: string): Promise<boolean> => {
      if (!open || !conversationId) return false
      try {
        if (!(await waitsOnServer(conversationId, open))) {
          await useChatStore.getState().hydrateConversationMessages(conversationId)
          return !stillOpen(open)
        }
      } catch {
        return false
      }
      if (stillOpen(open)) goOn(words)
      return true
    },
    [conversationId, open, goOn]
  )

  if (!open || (open.askedOf !== null && open.askedOf !== viewerId)) return null
  return { ...open, goOn, goOnIfStillWaiting }
}
