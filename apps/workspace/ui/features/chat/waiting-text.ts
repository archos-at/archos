import { create } from 'zustand'
import { useChatStore } from './store'

const CHAT_PAGE = /^\/app\/(personal|projects\/[^/]+)\/chat\/?$/

export const WAITING_FIELD_ATTRIBUTE = 'data-waiting-text'

export interface ChatOnItsWay {
  pathname: string
  session: string | null
  startsNew: boolean
  draftsBefore: number
  byPointer: boolean
}

export const useChatOnItsWay = create<{ onItsWay: ChatOnItsWay | null }>()(() => ({ onItsWay: null }))

const waitingField = (): HTMLTextAreaElement | null =>
  document.querySelector<HTMLTextAreaElement>(`textarea[${WAITING_FIELD_ATTRIBUTE}]`)

export function expectChat(address: URL, byPointer: boolean): boolean {
  if (!CHAT_PAGE.test(address.pathname)) return false
  useChatOnItsWay.setState({
    onItsWay: {
      pathname: address.pathname,
      session: address.searchParams.get('session'),
      startsNew: address.searchParams.has('new'),
      draftsBefore: useChatStore.getState().draftsStarted,
      byPointer,
    },
  })
  return true
}

export function stopExpectingChat(): void {
  if (useChatOnItsWay.getState().onItsWay && !waitingField()?.value) useChatOnItsWay.setState({ onItsWay: null })
}

export function hasArrived(
  chat: ChatOnItsWay,
  now: { pathname: string | null; conversationId: string | undefined; draftsStarted: number }
): boolean {
  if (now.pathname !== chat.pathname) return false
  if (chat.startsNew) return now.draftsStarted > chat.draftsBefore
  return chat.session === null || chat.session === now.conversationId
}

export function takeWaitingText(): { text: string; wasWriting: boolean } {
  const field = waitingField()
  const text = field?.value ?? ''
  const wasWriting = field !== null && document.activeElement === field
  if (field) field.value = ''
  useChatOnItsWay.setState({ onItsWay: null })
  return { text, wasWriting }
}

export function joinTexts(...texts: string[]): string {
  return texts.filter((text) => text.trim().length > 0).join('\n\n')
}
