import { useEffect, useState } from 'react'
import { postSearch } from '@/features/search'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { SEARCH_LIMIT_MAX } from '@/lib/search/search-wire'

/** Shorter words stand in nearly every message, and the server does not look for them there. */
export const SAID_MIN_LENGTH = 3
const TYPING_PAUSE_MS = 200

export interface SaidInChat {
  excerpt: string
  messageId: string | null
}

export interface SaidInChats {
  byChat: ReadonlyMap<string, SaidInChat>
  looking: boolean
  failed: boolean
}

const NOTHING: ReadonlyMap<string, SaidInChat> = new Map()

type Answer = { asked: string; byChat: ReadonlyMap<string, SaidInChat>; failed: boolean }

/** The chats of a side in whose messages the words were written, with the place. */
export function useSaidInChats(words: string, projectId: string | null): SaidInChats {
  const settled = useDebouncedValue(words, TYPING_PAUSE_MS)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const askable = words.length >= SAID_MIN_LENGTH
  const asked = `${projectId ?? ''}:${words}`

  useEffect(() => {
    if (settled !== words || !askable) return
    const controller = new AbortController()
    postSearch(
      projectId ? { scope: 'project', projectId } : {},
      { text: words, kinds: ['conversation'], limit: SEARCH_LIMIT_MAX, facets: false },
      controller.signal
    ).then(
      ({ sections }) => {
        const hits = sections.conversation?.hits ?? []
        const byChat = new Map(hits.flatMap(({ id, excerpt, messageId }) => (excerpt ? [[id, { excerpt, messageId }] as const] : [])))
        setAnswer({ asked, byChat, failed: false })
      },
      () => {
        if (!controller.signal.aborted) setAnswer({ asked, byChat: NOTHING, failed: true })
      }
    )
    return () => controller.abort()
  }, [settled, words, askable, asked, projectId])

  if (!askable) return { byChat: NOTHING, looking: false, failed: false }
  if (answer?.asked !== asked) return { byChat: NOTHING, looking: true, failed: false }
  return { byChat: answer.byChat, looking: false, failed: answer.failed }
}
