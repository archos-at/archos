import { useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useChatStore, type ChatStoreWithHydration } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { hasFinishedRun } from '@/features/chat/lib/session-activity'
import { waitsForYesOf } from '@/features/chat/turn-rows'
import { conversationActivity, type ConversationActivity } from '@/lib/turns/conversation-activity'
import { isHiddenJobConversation } from '@/features/chat/lib/project-scope'

export interface SessionRow {
  id: string
  title: string
  titleProvisional: boolean
  date: Date
  createdAt: Date
  untouched: boolean
  hasCompletedReport: boolean
  contentLocked: boolean
  temporary: boolean
  startedByAgent: boolean
  projectId: string | null
  shared: boolean
  activity: ConversationActivity | null
}

interface RowCache {
  byConversation: WeakMap<Conversation, SessionRow>
  byId: Map<string, SessionRow>
}

const sameRow = (a: SessionRow, b: SessionRow): boolean =>
  a.title === b.title &&
  a.titleProvisional === b.titleProvisional &&
  +new Date(a.date) === +new Date(b.date) &&
  +new Date(a.createdAt) === +new Date(b.createdAt) &&
  a.untouched === b.untouched &&
  a.hasCompletedReport === b.hasCompletedReport &&
  a.contentLocked === b.contentLocked &&
  a.temporary === b.temporary &&
  a.startedByAgent === b.startedByAgent &&
  a.projectId === b.projectId &&
  a.shared === b.shared &&
  a.activity === b.activity

const rowFor = (conversation: Conversation, activity: ConversationActivity | null, cache: RowCache): SessionRow => {
  const known = cache.byConversation.get(conversation)
  if (known && known.activity === activity) return known
  const built: SessionRow = {
    id: conversation.id,
    title: conversation.title,
    titleProvisional: conversation.titleProvisional === true,
    date: conversation.updatedAt,
    createdAt: conversation.createdAt,
    untouched: conversation.contentLocked !== true && conversation.messages.length === 0 && conversation.title.trim() === '',
    hasCompletedReport: hasFinishedRun(conversation.messages),
    contentLocked: conversation.contentLocked === true,
    temporary: conversation.temporary === true,
    startedByAgent: conversation.startedByAgent === true,
    projectId: conversation.projectId ?? null,
    shared: conversation.shared === true,
    activity,
  }
  const previous = cache.byId.get(conversation.id)
  const row = previous && sameRow(previous, built) ? previous : built
  cache.byConversation.set(conversation, row)
  cache.byId.set(conversation.id, row)
  return row
}

const activityOf = (
  conversation: Conversation,
  { turns, unseenAnswers, currentUserId }: ChatStoreWithHydration
): ConversationActivity | null => {
  const activity = conversationActivity(turns, unseenAnswers, conversation.id)
  return activity !== 'working' && waitsForYesOf(conversation.messages, currentUserId) ? 'waiting' : activity
}

export function useSessionRows(projectId?: string | null): SessionRow[] {
  const cache = useRef<RowCache>({ byConversation: new WeakMap(), byId: new Map() })
  return useChatStore(
    useShallow((s) => {
      if (!s.currentUserId) return []
      const side = projectId === undefined ? (s.projectId ?? null) : projectId
      return (
        s.conversations
          .filter(
            (c) =>
              c.userId === s.currentUserId &&
              (c.projectId ?? null) === side &&
              !isHiddenJobConversation(c)
          )
          .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt))
          .map((c) => rowFor(c, activityOf(c, s), cache.current))
      )
    })
  )
}
