import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useAuth } from '@/adapters/auth'
import { chatSideOf } from '@/components/shell/rail-mode'
import { linkedSession, useChatStore } from '@/features/chat/store'
import { textOwner } from '@/features/chat/waiting-text'

export interface EarlyText {
  text: string
  linkedTo: string | null
  editOf: string | null | undefined
  owner: string | null
}

export interface ComposerText {
  arriving: boolean
  early: RefObject<EarlyText | null>
  shownFor: RefObject<string | null | undefined>
  keepEarly: (text: string) => void
}

interface ComposerTextInput {
  conversationId: string | undefined
  addressSettled: boolean
  heldText: string | undefined
  setMessage: (text: string) => void
}

export function useChatGone(id: string | null): boolean {
  const side = chatSideOf(usePathname() ?? '')
  return useChatStore(
    (state) =>
      id !== null &&
      linkedSession(state, side, id) === 'gone' &&
      !state.conversations.some((chat) => chat.id === id && (chat.projectId ?? null) === side)
  )
}

function useNewChatPending(asked: boolean): boolean {
  const draftsStarted = useChatStore((state) => state.draftsStarted)
  const [draftsBefore, setDraftsBefore] = useState(draftsStarted)
  useEffect(() => {
    if (!asked) setDraftsBefore(draftsStarted)
  }, [asked, draftsStarted])
  return asked && draftsStarted === draftsBefore
}

function useLinkPending(linkedTo: string | null, conversationId: string | undefined): boolean {
  const [reached, setReached] = useState<string | null>(null)
  const gone = useChatGone(linkedTo)
  const here = linkedTo === null || linkedTo === conversationId
  useEffect(() => {
    if (here) setReached(linkedTo)
  }, [here, linkedTo])
  return !here && reached !== linkedTo && !gone
}

export function useComposerText({ conversationId, addressSettled, heldText, setMessage }: ComposerTextInput): ComposerText {
  const params = useSearchParams()
  const startsNew = (params?.get('new') ?? null) !== null
  const linkedTo = startsNew ? null : (params?.get('session') ?? null)
  const newChatPending = useNewChatPending(startsNew)
  const linkPending = useLinkPending(linkedTo, conversationId)
  const arriving = !addressSettled || newChatPending || linkPending

  const { user, organizationId } = useAuth()
  const owner = textOwner(user?.id, organizationId)
  const lastOwner = useRef(owner)
  const early = useRef<EarlyText | null>(null)
  const shownFor = useRef<string | null | undefined>(null)
  const getComposerDraft = useChatStore((state) => state.getComposerDraft)

  useEffect(() => {
    if (!owner) return
    lastOwner.current = owner
    if (!early.current?.owner || early.current.owner === owner) return
    early.current = null
    shownFor.current = null
    setMessage('')
  }, [owner, setMessage])

  useEffect(() => {
    if (arriving) {
      if (shownFor.current === null) return
      shownFor.current = null
      if (early.current === null) setMessage('')
      return
    }
    if (early.current !== null || shownFor.current === conversationId) return
    shownFor.current = conversationId
    const draft = conversationId ? getComposerDraft(conversationId) : ''
    setMessage(draft.trim() === heldText ? '' : draft)
  }, [arriving, conversationId, getComposerDraft, heldText, setMessage, owner])

  const keepEarly = useCallback(
    (text: string) => {
      early.current = { text, linkedTo, editOf: shownFor.current, owner: lastOwner.current }
    },
    [linkedTo]
  )

  return { arriving, early, shownFor, keepEarly }
}
