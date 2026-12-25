import { useCallback, useMemo, useRef, useState } from 'react'
import { useChatStore } from '@/features/chat/store'
import type {
  MentionPickerAria,
  MentionPickerHandle,
} from '@/features/collaboration/components/MentionPicker'
import { useMentionCandidates } from '@/features/collaboration/hooks/use-sharing'
import { findMentionQuery, type DraftMention, type MentionQuery } from '@/lib/mentions/mention-text'
import { isAgentMentionId } from '@/lib/mentions/types'

const NO_MENTIONS: DraftMention[] = []

interface ComposerMentionsInput {
  currentSessionId: string | undefined
  canMention: boolean
  draftLocked: boolean
}

export function useComposerMentions({
  currentSessionId,
  canMention,
  draftLocked,
}: ComposerMentionsInput) {
  const ensureSession = useChatStore((state) => state.ensureSession)
  const ensureConversationExists = useChatStore((state) => state._ensureConversationExists)
  const chatMentions = useChatStore((state) => (currentSessionId ? state.composerMentions[currentSessionId] : undefined))
  const setComposerMentions = useChatStore((state) => state.setComposerMentions)
  const [beforeTheChat, setBeforeTheChat] = useState(NO_MENTIONS)
  const mentions = currentSessionId ? (chatMentions ?? NO_MENTIONS) : beforeTheChat
  const [mentionQuery, setMentionQuery] = useState<MentionQuery | null>(null)
  const [mentionDismissed, setMentionDismissed] = useState(false)
  const [mentionRequested, setMentionRequested] = useState(false)
  const [mentionAria, setMentionAria] = useState<MentionPickerAria>({
    listboxId: null,
    activeOptionId: null,
  })
  const mentionPickerRef = useRef<MentionPickerHandle>(null)

  const setMentions = useCallback(
    (next: DraftMention[]) =>
      currentSessionId ? setComposerMentions(currentSessionId, next) : setBeforeTheChat(next),
    [currentSessionId, setComposerMentions]
  )
  const beforeTheChatRef = useRef(beforeTheChat)
  beforeTheChatRef.current = beforeTheChat
  const takeMentionsInto = useCallback(
    (startedChatId: string) => {
      if (beforeTheChatRef.current.length === 0) return
      setComposerMentions(startedChatId, beforeTheChatRef.current)
      setBeforeTheChat(NO_MENTIONS)
    },
    [setComposerMentions]
  )

  const {
    data: mentionData,
    loading: mentionsLoading,
    restart: restartMentionCandidates,
  } = useMentionCandidates(currentSessionId ?? null, canMention && mentionRequested)

  const mentionRetryRef = useRef<(() => void) | null>(null)
  mentionRetryRef.current =
    mentionData === null && !mentionsLoading ? restartMentionCandidates : null
  const ensureConversationRef = useRef<() => void>(() => {})
  ensureConversationRef.current = () => {
    ensureSession()
    void ensureConversationExists()
  }
  const mentionFragmentOpenRef = useRef(false)

  const syncMentionQuery = useCallback((value: string, caret: number | null) => {
    const range = !canMention || caret === null ? null : findMentionQuery(value, caret)
    setMentionQuery(range)
    if (range) {
      if (!mentionFragmentOpenRef.current) {
        ensureConversationRef.current()
        mentionRetryRef.current?.()
      }
      mentionFragmentOpenRef.current = true
      setMentionRequested(true)
      return
    }
    mentionFragmentOpenRef.current = false
    setMentionDismissed(false)
  }, [canMention])

  const mentionPickerOpen =
    canMention &&
    mentionQuery !== null &&
    !mentionDismissed &&
    !draftLocked &&
    (mentionsLoading || mentionData !== null)

  const sendableMentions = useMemo(
    () => (canMention ? mentions : mentions.filter((mention) => isAgentMentionId(mention.targetId))),
    [canMention, mentions]
  )

  return {
    mentions,
    sendableMentions,
    setMentions,
    takeMentionsInto,
    mentionQuery,
    setMentionQuery,
    setMentionDismissed,
    mentionAria,
    setMentionAria,
    mentionPickerRef,
    mentionData,
    mentionsLoading,
    syncMentionQuery,
    mentionPickerOpen,
  }
}
