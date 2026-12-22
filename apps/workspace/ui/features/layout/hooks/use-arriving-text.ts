import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { chatSideOf } from '@/components/shell/rail-mode'
import { linkedSession, useChatStore } from '@/features/chat/store'
import { hasArrived, joinTexts, keptFor, setTextAside, takeWaitingText, useWaitingText } from '@/features/chat/waiting-text'

interface ArrivingTextInput {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  canWrite: boolean
  refusesText: boolean
  conversationId: string | undefined
  message: string
  write: (text: string) => void
}

export function useNewChatPending(): boolean {
  const asked = (useSearchParams()?.get('new') ?? null) !== null
  const draftsStarted = useChatStore((state) => state.draftsStarted)
  const [draftsBefore, setDraftsBefore] = useState(draftsStarted)
  useEffect(() => {
    if (!asked) setDraftsBefore(draftsStarted)
  }, [asked, draftsStarted])
  return asked && draftsStarted === draftsBefore
}

export function useEarlyText(): { typedEarly: RefObject<string | null>; keepEarly: (text: string) => void } {
  const typedEarly = useRef<string | null>(null)
  const keepEarly = useCallback((text: string) => {
    typedEarly.current = text.trim() ? text : null
  }, [])
  return { typedEarly, keepEarly }
}

export function useArrivingText(
  { textareaRef, canWrite, refusesText, conversationId, message, write }: ArrivingTextInput,
  typedEarly: RefObject<string | null>,
  newChatPending: boolean
): void {
  const pathname = usePathname()
  const onItsWay = useWaitingText((state) => state.onItsWay)
  const kept = useWaitingText((state) => state.kept)
  const draftsStarted = useChatStore((state) => state.draftsStarted)
  const userId = useChatStore((state) => state.currentUserId)
  const expected = onItsWay?.pathname === pathname ? onItsWay : null
  const missing = useChatStore(
    (state) =>
      expected?.session != null &&
      linkedSession(state, chatSideOf(expected.pathname), expected.session) === 'gone' &&
      !state.conversations.some((conversation) => conversation.id === expected.session)
  )
  const ready = canWrite && !newChatPending

  useLayoutEffect(() => {
    const typed = textareaRef.current?.value ?? ''
    if (!typed || message !== '') return
    write(joinTexts(ready && conversationId ? useChatStore.getState().getComposerDraft(conversationId) : '', typed))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refused =
    refusesText &&
    expected !== null &&
    (expected.startsNew ? conversationId === undefined : expected.session === null || expected.session === conversationId)
  useEffect(() => {
    if (refused || missing) setTextAside()
  }, [refused, missing])

  const messageBelongsTo = useRef(conversationId)
  useEffect(() => {
    if (!ready) return
    const now = { pathname, conversationId, draftsStarted }
    const early = typedEarly.current
    const arrived = onItsWay !== null && hasArrived(onItsWay, now)
    const delivers = arrived || keptFor(kept, now).length > 0
    if (!delivers && early === null) return
    typedEarly.current = null
    const { text, wasWriting } = delivers ? takeWaitingText(now) : { text: '', wasWriting: false }
    const shown = messageBelongsTo.current === conversationId ? message : ''
    const draft = conversationId ? useChatStore.getState().getComposerDraft(conversationId) : shown
    if (text || early !== null) write(joinTexts(early ?? draft, text))
    const field = textareaRef.current
    const fine = window.matchMedia?.('(pointer: fine)').matches
    if (!field || !(wasWriting || (arrived && onItsWay.byPointer && fine))) return
    field.focus({ preventScroll: true })
    requestAnimationFrame(() => {
      if (document.activeElement === field) field.setSelectionRange(field.value.length, field.value.length)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, userId, onItsWay, kept, pathname, conversationId, draftsStarted, textareaRef, typedEarly, write])

  useEffect(() => {
    messageBelongsTo.current = conversationId
  }, [conversationId])
}
