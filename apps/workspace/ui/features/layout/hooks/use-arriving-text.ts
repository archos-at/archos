import { useEffect, useLayoutEffect, type RefObject } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/adapters/auth'
import { useChatStore } from '@/features/chat/store'
import {
  hasArrived,
  joinTexts,
  keepForChat,
  keptFor,
  setTextAside,
  takeWaitingText,
  textOwner,
  useWaitingText,
} from '@/features/chat/waiting-text'
import { useChatGone, type ComposerText, type EarlyText } from './use-composer-text'

interface ArrivingTextInput {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  canWrite: boolean
  refusesText: boolean
  conversationId: string | undefined
  message: string
  write: (text: string) => void
}

const draftOf = (conversationId: string | undefined): string =>
  conversationId ? useChatStore.getState().getComposerDraft(conversationId) : ''

function settleEarly(early: EarlyText | null, conversationId: string | undefined, pathname: string | null): string {
  const draft = draftOf(conversationId)
  if (early === null) return draft
  if (early.linkedTo !== null && early.linkedTo !== conversationId) {
    if (pathname) keepForChat(pathname, early.linkedTo, early.text)
    return draft
  }
  return conversationId && early.editOf === conversationId ? early.text : joinTexts(draft, early.text)
}

export function useArrivingText(
  { textareaRef, canWrite, refusesText, conversationId, message, write }: ArrivingTextInput,
  { arriving, early, shownFor }: ComposerText
): void {
  const pathname = usePathname()
  const onItsWay = useWaitingText((state) => state.onItsWay)
  const kept = useWaitingText((state) => state.kept)
  const heldFor = useWaitingText((state) => state.owner)
  const draftsStarted = useChatStore((state) => state.draftsStarted)
  const { user, organizationId } = useAuth()
  const owner = textOwner(user?.id, organizationId)
  const expected = onItsWay?.pathname === pathname ? onItsWay : null
  const missing = useChatGone(expected?.session ?? null)
  const ready = canWrite && !arriving

  useLayoutEffect(() => {
    const typed = textareaRef.current?.value ?? ''
    if (!typed || message !== '') return
    write(joinTexts(ready ? draftOf(conversationId) : '', typed))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refused =
    refusesText &&
    expected !== null &&
    (expected.startsNew ? conversationId === undefined : expected.session === null || expected.session === conversationId)
  useEffect(() => {
    if (refused || missing) setTextAside()
  }, [refused, missing])

  useEffect(() => {
    if (!ready) return
    const now = { pathname, conversationId, draftsStarted }
    const mayTake = heldFor === null || heldFor === owner
    const arrived = mayTake && onItsWay !== null && hasArrived(onItsWay, now)
    const delivers = arrived || (mayTake && keptFor(kept, now).length > 0)
    if (!delivers && early.current === null) return
    const { text, wasWriting } = delivers ? takeWaitingText(now) : { text: '', wasWriting: false }
    if (text || early.current !== null) {
      const own = settleEarly(early.current, conversationId, pathname)
      early.current = null
      shownFor.current = conversationId
      write(joinTexts(own, text))
    }
    const field = textareaRef.current
    const fine = window.matchMedia?.('(pointer: fine)').matches
    if (!field || !(wasWriting || (arrived && onItsWay.byPointer && fine))) return
    field.focus({ preventScroll: true })
    requestAnimationFrame(() => {
      if (document.activeElement === field) field.setSelectionRange(field.value.length, field.value.length)
    })
  }, [ready, owner, heldFor, onItsWay, kept, pathname, conversationId, draftsStarted, textareaRef, early, shownFor, write])
}
