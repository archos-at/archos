import { useEffect, useSyncExternalStore } from 'react'
import { useChatStore } from '@/features/chat/store'
import { chatActivityOf } from '@/features/chat/chat-activity'
import { useTranslations } from '@/i18n'
import { researchCopy } from '@/i18n/namespaces/research'
import { statusKeyFor } from '../lib/session-status-key'

const subscribeToVisibility = (onChange: () => void): (() => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

/** Holds the words in front of the page's own title, also when the page writes that anew. */
function useTitleInFront(words: string | null): void {
  useEffect(() => {
    if (words === null) return
    let page = document.title
    let shown = ''
    const show = (): void => {
      if (document.title === shown) return
      page = document.title
      shown = `${words} · ${page}`
      document.title = shown
    }
    show()
    const observer = new MutationObserver(show)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      if (document.title === shown) document.title = page
    }
  }, [words])
}

/** The browser tab names the open chat and, while the person is in another tab, says what became of their question. */
export function useChatTabTitle(): void {
  const t = useTranslations(researchCopy)
  const away = useSyncExternalStore(subscribeToVisibility, () => document.visibilityState === 'hidden', () => false)
  const title = useChatStore((s) => {
    const open = s.currentConversation
    return !open || open.contentLocked || open.temporary ? '' : open.title.trim()
  })
  const activity = useChatStore((s) => (s.currentConversation ? chatActivityOf(s.currentConversation, s) : null))
  const news = away && activity !== null && activity !== 'working' ? statusKeyFor({ activity }) : null
  useTitleInFront([news && t(news), title].filter(Boolean).join(': ') || null)
}
