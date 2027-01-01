import { useCallback, useEffect, type KeyboardEvent, type RefObject } from 'react'
import { toast } from 'sonner'
import type { useWebSocketChat } from '@/features/chat'
import { useChatStore } from '@/features/chat/store'
import type { OpenQuestions } from '@/features/chat/agent-questions'
import { excerptFor } from '@/features/chat/answer-excerpt'
import { resolveAddressee, sendMessageOptions } from '@/features/collaboration/lib/composer-routing'
import { joinTexts } from '@/features/chat/waiting-text'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { researchCopy } from '@/i18n/namespaces/research'
import { bumpThreadRevision } from '@/shared/collaboration/thread-sharing'
import type { DraftMention, MentionQuery } from '@/lib/mentions/mention-text'
import type { MaskedText } from '@/lib/upload-screening/content-screen'
import {
  SEND_CONTROL_SWAP_GUARD_MS,
  mentionRefusalMessage,
  normalizeSendResult,
  releaseSoftKeyboard,
} from '../components/input-area/composer-helpers'
import type { HeldForUpload, TextToHold } from './use-held-message'
import type { ScreeningHold } from '../components/input-area/composer-types'

interface ComposerSubmitInput {
  wsChat: ReturnType<typeof useWebSocketChat>
  message: string
  setMessage: (value: string) => void
  mentions: DraftMention[]
  setMentions: (value: DraftMention[]) => void
  setMentionQuery: (value: MentionQuery | null) => void
  canCollaborate: boolean
  threadAwaitsHuman: boolean
  currentConversationId: string | undefined
  arriving: boolean
  disabled: boolean
  steering: boolean
  isResponseMode: boolean
  questions: OpenQuestions | null
  pendingCount: number
  uploadFailed: boolean
  /** The file has been read and the agent can open it. */
  isReady: (fileName: string) => boolean
  heldForUpload: HeldForUpload
  screeningHold: ScreeningHold | null
  setScreeningHold: (value: ScreeningHold | null) => void
  screenChat: (text: string) => MaskedText
  onStoppedTyping: () => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  /** The button beside the field stops the answer: nothing stands in the field that could be added to it. */
  sendStops: boolean
  sendControlSwappedAtRef: { current: number }
}

const beingSent = new Map<string, string[]>()

const isBeingSent = (chatId: string | undefined, text: string): boolean =>
  chatId !== undefined && (beingSent.get(chatId) ?? []).includes(text.trim())

async function whileBeingSent<T>(chatId: string | undefined, text: string, sending: T): Promise<Awaited<T>> {
  if (chatId === undefined) return await sending
  beingSent.set(chatId, [...(beingSent.get(chatId) ?? []), text])
  try {
    return await sending
  } finally {
    const others = [...(beingSent.get(chatId) ?? [])]
    others.splice(others.indexOf(text), 1)
    if (others.length > 0) beingSent.set(chatId, others)
    else beingSent.delete(chatId)
  }
}

export function useComposerSubmit({
  wsChat,
  message,
  setMessage,
  mentions,
  setMentions,
  setMentionQuery,
  canCollaborate,
  threadAwaitsHuman,
  currentConversationId,
  arriving,
  disabled,
  steering,
  isResponseMode,
  questions,
  pendingCount,
  uploadFailed,
  isReady,
  heldForUpload,
  screeningHold,
  setScreeningHold,
  screenChat,
  onStoppedTyping,
  textareaRef,
  sendStops,
  sendControlSwappedAtRef,
}: ComposerSubmitInput) {
  const t = useTranslations(researchCopy)
  const tCollab = useTranslations(collaborationCopy)
  const clearComposerDraft = useChatStore((state) => state.clearComposerDraft)
  const setComposerDraft = useChatStore((state) => state.setComposerDraft)
  const stopStreaming = useChatStore((s) => s.stopStreaming)
  const { sendMessage, respondToInteraction, noteSendIntent, steer } = wsChat
  const { held, holdForUpload, release, fileFailed, readyToSend } = heldForUpload

  const restoreUnsent = useCallback(
    (text: string, named: readonly DraftMention[], chatId: string | undefined, isNewer: (draft: string) => boolean) => {
      const { currentConversation, getComposerDraft, composerMentions, setComposerMentions } = useChatStore.getState()
      const draft = chatId ? getComposerDraft(chatId) : ''
      const both = joinTexts(text, isNewer(draft) && !isBeingSent(chatId, draft) ? draft : '')
      if (chatId) {
        setComposerDraft(chatId, both)
        const kept = composerMentions[chatId] ?? []
        const lost = named.filter(({ targetId }) => !kept.some((mention) => mention.targetId === targetId))
        if (lost.length > 0) setComposerMentions(chatId, [...lost, ...kept])
      }
      if (!chatId || chatId === currentConversation?.id) setMessage(both)
      return both
    },
    [setMessage, setComposerDraft]
  )

  const handleSubmit = useCallback(
    async (heldMessage?: TextToHold, maskedText?: string) => {
      const waits = heldMessage?.reply === true && !heldMessage.withoutFiles && maskedText === undefined && pendingCount > 0
      if (waits) return holdForUpload(heldMessage)
      const source = maskedText ?? heldMessage?.text ?? message
      if (!source.trim() || arriving || (disabled && !steering)) return
      noteSendIntent()
      const currentMessage = source.trim()

      if (maskedText === undefined) {
        const screened = screenChat(currentMessage)
        if (screened.findings.length > 0) {
          if (!heldMessage || heldMessage.reply) return setScreeningHold({ masked: screened, held: heldMessage })
          const standing = restoreUnsent(currentMessage, heldMessage.mentions, currentConversationId, (draft) => draft.trim() !== currentMessage)
          return setScreeningHold({ masked: screenChat(standing) })
        }
      }
      const submittingSessionId = currentConversationId

      if (disabled && steering) {
        if (!steer({ text: currentMessage })) return
        setMessage('')
        setMentionQuery(null)
        onStoppedTyping()
        if (submittingSessionId) clearComposerDraft(submittingSessionId)
        return
      }

      if (heldMessage?.reply) {
        respondToInteraction?.(currentMessage)
        questions?.forget()
        return
      }

      if (isResponseMode && respondToInteraction) {
        setMessage('')
        releaseSoftKeyboard(textareaRef.current)
        onStoppedTyping()
        if (submittingSessionId) clearComposerDraft(submittingSessionId)
        respondToInteraction(currentMessage)
        return
      }

      const sent = resolveAddressee({
        text: currentMessage,
        mentions: heldMessage?.mentions ?? mentions,
        awaitingHuman: threadAwaitsHuman,
        canCollaborate,
      })
      const sentHumans = sent.humans

      if (heldMessage === undefined && pendingCount > 0) {
        holdForUpload({ text: currentMessage, mentions: sent.mentions })
        setMessage('')
        setMentionQuery(null)
        onStoppedTyping()
        return
      }

      const sentText = (heldMessage?.text ?? message).trim()
      const typedSince = (text: string): boolean => text.trim() !== sentText
      if (!typedSince(message)) setMessage('')
      setMentionQuery(null)
      releaseSoftKeyboard(textareaRef.current)
      onStoppedTyping()
      const excerpt = excerptFor(useChatStore.getState().composerExcerpt, submittingSessionId)
      let sentIn = submittingSessionId
      const answerExcerpt = excerpt ? { messageId: excerpt.messageId, text: excerpt.text } : undefined
      try {
        const routed = sendMessageOptions(sent.routing)
        const options = answerExcerpt ? { ...routed, answerExcerpt } : routed
        const sending = options ? sendMessage(currentMessage, options) : sendMessage(currentMessage)
        sentIn ??= useChatStore.getState().currentConversation?.id
        const { ok, outcome } = normalizeSendResult(await whileBeingSent(sentIn, sentText, sending))
        if (!ok) {
          restoreUnsent(currentMessage, sent.mentions, sentIn, typedSince)
          const refusal = mentionRefusalMessage(outcome, sentHumans, tCollab)
          toast.error(refusal ?? t('inputArea.messageNotSent'), {
            description: refusal ? undefined : t('inputArea.messageNotSentDesc'),
          })
          return
        }
        const draft = submittingSessionId ? useChatStore.getState().getComposerDraft(submittingSessionId) : ''
        if (!submittingSessionId) setMentions([])
        else if (!draft.trim() || !typedSince(draft)) clearComposerDraft(submittingSessionId)
        if (excerpt && useChatStore.getState().composerExcerpt === excerpt) useChatStore.getState().setComposerExcerpt(null)
        if (sent.mentions.length > 0 && submittingSessionId) {
          bumpThreadRevision(submittingSessionId)
        }
      } catch (error) {
        console.error('Failed to send message:', error)
        restoreUnsent(currentMessage, sent.mentions, sentIn, typedSince)
        toast.error(t('inputArea.messageNotSent'), {
          description: t('inputArea.messageNotSentDesc'),
        })
      }
    },
    [
      message,
      mentions,
      arriving,
      disabled,
      steering,
      steer,
      pendingCount,
      isResponseMode,
      questions,
      respondToInteraction,
      sendMessage,
      noteSendIntent,
      screenChat,
      threadAwaitsHuman,
      canCollaborate,
      currentConversationId,
      clearComposerDraft,
      holdForUpload,
      restoreUnsent,
      setMentions,
      setScreeningHold,
      onStoppedTyping,
      t,
      tCollab,
    ]
  )

  const sendReply = useCallback((text: string) => void handleSubmit({ text, mentions: [], reply: true }), [handleSubmit])

  const submit = useCallback(() => {
    if (!questions) return void handleSubmit()
    if (!questions.isAnswered || arriving || disabled) return
    setMentionQuery(null)
    setScreeningHold(null)
    onStoppedTyping()
    const reply = questions.answer()
    if (reply === null) return
    releaseSoftKeyboard(textareaRef.current)
    sendReply(reply)
  }, [questions, handleSubmit, arriving, disabled, setScreeningHold, onStoppedTyping, sendReply])

  useEffect(() => {
    if (held === null || !readyToSend || disabled) return
    release()
    if (!held.reply) return void handleSubmit(held)
    if (questions && !fileFailed) sendReply(questions.reply())
  }, [held, readyToSend, disabled, release, fileFailed, handleSubmit, questions, sendReply])

  const asked = useChatStore((state) => (state.composerPrefill?.send ? state.composerPrefill : null))
  const filesComing = useChatStore((state) => state.filesOnTheirWay || state.filesToAttach.length > 0)
  const consumeComposerPrefill = useChatStore((state) => state.consumeComposerPrefill)
  useEffect(() => {
    if (asked === null || arriving || filesComing || consumeComposerPrefill() === null) return
    if (disabled || isResponseMode || (asked.aboutFiles && uploadFailed)) return void restoreUnsent(asked.text, [], currentConversationId, () => true)
    if (pendingCount > 0) return holdForUpload({ text: asked.text, mentions: [] })
    void handleSubmit({ text: asked.text, mentions: [] })
  }, [asked, arriving, filesComing, consumeComposerPrefill, disabled, isResponseMode, uploadFailed, pendingCount, holdForUpload, restoreUnsent, currentConversationId, handleSubmit])

  const sendScreenedMasked = useCallback(() => {
    if (screeningHold === null) return
    setScreeningHold(null)
    void handleSubmit(screeningHold.held, screeningHold.masked.text)
  }, [screeningHold, setScreeningHold, handleSubmit])

  const editScreened = useCallback(() => {
    if (screeningHold === null) return
    setScreeningHold(null)
    if (screeningHold.held?.reply) questions?.goToWords((own) => screenChat(own).findings.length > 0)
    textareaRef.current?.focus()
  }, [screeningHold, setScreeningHold, questions, screenChat])

  const sendHeldNow = useCallback(() => {
    if (held === null || (disabled && !steering)) return
    release()
    if (!held.reply) return void handleSubmit(held)
    if (questions) void handleSubmit({ ...held, text: questions.reply(isReady), withoutFiles: true })
  }, [held, disabled, steering, release, handleSubmit, questions, isReady])

  const handleSendControlClick = useCallback(() => {
    if (performance.now() - sendControlSwappedAtRef.current < SEND_CONTROL_SWAP_GUARD_MS) return
    if (sendStops) {
      stopStreaming?.()
      return
    }
    submit()
  }, [sendStops, stopStreaming, submit])

  /** Stop beside Send: it leaves with the press, so the focus goes back to what is being written. */
  const handleStopClick = useCallback(() => {
    textareaRef.current?.focus()
    stopStreaming?.()
  }, [stopStreaming, textareaRef])

  const handleSendControlKeyDown = useCallback((e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.repeat && e.key === 'Enter') e.preventDefault()
  }, [])

  return {
    handleSubmit: submit,
    sendReply,
    sendScreenedMasked,
    editScreened,
    sendHeldNow,
    handleSendControlClick,
    handleStopClick,
    handleSendControlKeyDown,
  }
}
