import { create } from 'zustand'
import { useChatStore } from './store'

const CHAT_PAGE = /^\/app\/(personal|projects\/[^/]+)\/chat\/?$/

export const WAITING_FIELD_ATTRIBUTE = 'data-waiting-text'

export interface ChatOnItsWay {
  pathname: string
  leftFrom: string | null
  session: string | null
  startsNew: boolean
  draftsBefore: number
  byPointer: boolean
}

export interface KeptText {
  chat: ChatOnItsWay
  text: string
}

interface WaitingText {
  owner: string | null
  onItsWay: ChatOnItsWay | null
  kept: KeptText[]
}

export const useWaitingText = create<WaitingText>()(() => ({ owner: null, onItsWay: null, kept: [] }))

const waitingField = (): HTMLTextAreaElement | null =>
  document.querySelector<HTMLTextAreaElement>(`textarea[${WAITING_FIELD_ATTRIBUTE}]`)

const sameChat = (a: ChatOnItsWay, b: ChatOnItsWay): boolean =>
  a.pathname === b.pathname && a.session === b.session && a.startsNew === b.startsNew

export function joinTexts(...texts: string[]): string {
  return texts.filter((text) => text.trim().length > 0).join('\n\n')
}

function emptyField(): string {
  const field = waitingField()
  const text = field?.value ?? ''
  if (field) field.value = ''
  return text
}

function withText(kept: KeptText[], chat: ChatOnItsWay, text: string): KeptText[] {
  if (!text.trim()) return kept
  const earlier = kept.find((entry) => sameChat(entry.chat, chat))
  return [...kept.filter((entry) => entry !== earlier), { chat, text: joinTexts(earlier?.text ?? '', text) }]
}

export function setTextAside(): void {
  const { onItsWay, kept } = useWaitingText.getState()
  if (!onItsWay) return
  const field = waitingField()
  const wasWriting = field !== null && document.activeElement === field
  const text = emptyField()
  if (wasWriting) {
    field.blur()
    document.getElementById('main-content')?.focus({ preventScroll: true })
  }
  useWaitingText.setState({ onItsWay: null, kept: withText(kept, onItsWay, text) })
}

export function keepForChat(pathname: string, session: string, text: string): void {
  const chat = { pathname, leftFrom: null, session, startsNew: false, draftsBefore: 0, byPointer: false }
  useWaitingText.setState({ kept: withText(useWaitingText.getState().kept, chat, text) })
}

export function discardKept(entry: KeptText): void {
  useWaitingText.setState({ kept: useWaitingText.getState().kept.filter((other) => other !== entry) })
}

export function expectChat(address: URL, leftFrom: string | null, byPointer: boolean): boolean {
  if (!CHAT_PAGE.test(address.pathname)) return false
  const chat: ChatOnItsWay = {
    pathname: address.pathname,
    leftFrom,
    session: address.searchParams.get('session'),
    startsNew: address.searchParams.has('new'),
    draftsBefore: useChatStore.getState().draftsStarted,
    byPointer,
  }
  const { onItsWay } = useWaitingText.getState()
  if (onItsWay && !sameChat(onItsWay, chat)) setTextAside()
  useWaitingText.setState({ onItsWay: chat })
  return true
}

export interface OpenChat {
  pathname: string | null
  conversationId: string | undefined
  draftsStarted: number
}

export function hasArrived(chat: ChatOnItsWay, now: OpenChat): boolean {
  if (now.pathname !== chat.pathname) return false
  if (chat.startsNew) return now.conversationId === undefined && now.draftsStarted > chat.draftsBefore
  return chat.session === null || chat.session === now.conversationId
}

export function keptFor(kept: readonly KeptText[], now: OpenChat): KeptText[] {
  return kept.filter(
    ({ chat }) => hasArrived(chat, now) && (chat.startsNew || chat.session !== null || now.conversationId === undefined)
  )
}

export function takeWaitingText(now: OpenChat): { text: string; wasWriting: boolean } {
  const { onItsWay, kept } = useWaitingText.getState()
  const field = waitingField()
  const here = onItsWay !== null && hasArrived(onItsWay, now)
  const wasWriting = here && field !== null && document.activeElement === field
  const forThisChat = keptFor(kept, now)
  const text = joinTexts(...forThisChat.map((entry) => entry.text), here ? emptyField() : '')
  useWaitingText.setState({
    onItsWay: here ? null : onItsWay,
    kept: kept.filter((entry) => !forThisChat.includes(entry)),
  })
  return { text, wasWriting }
}

export const textOwner = (userId: string | undefined, organizationId: string | undefined): string | null =>
  userId ? `${userId}:${organizationId ?? ''}` : null

export function dropWaitingText(): void {
  emptyField()
  useWaitingText.setState({ onItsWay: null, kept: [] })
}

export function belongTo(owner: string): void {
  const before = useWaitingText.getState().owner
  if (before !== null && before !== owner) dropWaitingText()
  useWaitingText.setState({ owner })
}

const STORED_AT = 'chat.kept-text'

export function storeKeptText(owner: string): void {
  setTextAside()
  const { kept } = useWaitingText.getState()
  try {
    if (kept.length === 0) window.sessionStorage.removeItem(STORED_AT)
    else window.sessionStorage.setItem(STORED_AT, JSON.stringify({ owner, kept }))
  } catch {
    // Storage unavailable: the text lives as long as the page does.
  }
}

export function restoreKeptText(owner: string): void {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(STORED_AT) ?? 'null')
    window.sessionStorage.removeItem(STORED_AT)
    if (!stored || typeof stored !== 'object' || (stored as { owner?: unknown }).owner !== owner) return
    const { kept } = stored as { kept: KeptText[] }
    const { draftsStarted } = useChatStore.getState()
    useWaitingText.setState({
      kept: [
        ...kept.map((entry) => ({ ...entry, chat: { ...entry.chat, draftsBefore: draftsStarted - 1 } })),
        ...useWaitingText.getState().kept,
      ],
    })
  } catch {
    // Unreadable or unavailable: there is nothing to bring back.
  }
}
