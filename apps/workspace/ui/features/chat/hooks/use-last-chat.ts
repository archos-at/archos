import { useShallow } from 'zustand/react/shallow'
import { confirmedOnSide } from '../lib/confirmed-on-side'
import { conversationsOnSide } from '../lib/project-scope'
import { serverSideKey, useChatStore } from '../store'
import type { Conversation } from '../types'

export interface LastChat {
  chat: Conversation
  /** False until the server has said which chats still exist. */
  isConfirmed: boolean
}

const canBeContinued = (chat: Conversation): boolean => !chat.startedByAgent && !chat.contentLocked && chat.title.trim() !== ''

const newestFirst = (a: Conversation, b: Conversation): number => +new Date(b.updatedAt) - +new Date(a.updatedAt)

/** The chat somebody was in before the one that is open, in the same project. */
export function useLastChat(projectId: string | null): LastChat | null {
  const chats = useChatStore(
    useShallow((state) =>
      conversationsOnSide(state.conversations, state.currentUserId, projectId)
        .filter((chat) => chat.id !== state.currentConversation?.id && canBeContinued(chat))
        .sort(newestFirst)
    )
  )
  const listing = useChatStore((state) => state.serverSides[projectId === null ? serverSideKey('personal') : serverSideKey('project', projectId)])
  const [confirmed] = confirmedOnSide(chats.map((chat) => ({ chat, id: chat.id, createdAt: chat.createdAt, untouched: false })), listing, () => false)
  if (confirmed) return { chat: confirmed.chat, isConfirmed: true }
  return listing === undefined && chats[0] ? { chat: chats[0], isConfirmed: false } : null
}
