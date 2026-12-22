import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useChatStore } from '@/features/chat/store'
import { hasArrived, joinTexts, takeWaitingText, useChatOnItsWay } from '@/features/chat/waiting-text'

interface ArrivingTextInput {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  canWrite: boolean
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

export function useHeldText(): { held: RefObject<string | null>; hold: (text: string) => void } {
  const held = useRef<string | null>(null)
  const hold = useCallback((text: string) => {
    held.current = text.trim() ? text : null
  }, [])
  return { held, hold }
}

export function useArrivingText(
  { textareaRef, canWrite, conversationId, message, write }: ArrivingTextInput,
  held: RefObject<string | null>,
  newChatPending: boolean
): void {
  const pathname = usePathname()
  const onItsWay = useChatOnItsWay((state) => state.onItsWay)
  const draftsStarted = useChatStore((state) => state.draftsStarted)
  const userId = useChatStore((state) => state.currentUserId)
  const ready = canWrite && !newChatPending

  useLayoutEffect(() => {
    const typed = textareaRef.current?.value ?? ''
    if (!typed || message !== '') return
    write(joinTexts(ready && conversationId ? useChatStore.getState().getComposerDraft(conversationId) : '', typed))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!ready || held.current === null) return
    const text = held.current
    held.current = null
    if (text.trim()) write(text)
  }, [ready, userId, held, write])

  useEffect(() => {
    if (!ready || !onItsWay || !hasArrived(onItsWay, { pathname, conversationId, draftsStarted })) return
    const { text, wasWriting } = takeWaitingText()
    const field = textareaRef.current
    if (text) {
      const draft = conversationId ? useChatStore.getState().getComposerDraft(conversationId) : ''
      write(joinTexts(draft, text))
    }
    const fine = window.matchMedia?.('(pointer: fine)').matches
    if (!field || !(wasWriting || (onItsWay.byPointer && fine))) return
    field.focus({ preventScroll: true })
    requestAnimationFrame(() => {
      if (document.activeElement === field) field.setSelectionRange(field.value.length, field.value.length)
    })
  }, [ready, onItsWay, pathname, conversationId, draftsStarted, textareaRef, write])
}
