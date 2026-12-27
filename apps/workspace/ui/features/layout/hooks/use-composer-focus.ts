import { type RefObject, useEffect, useState } from 'react'
import { useAskFrame } from '@/features/chat/ask-frame'
import { useChatStore } from '@/features/chat/store'

/** Puts the cursor into the field once the person has started something that they write there. */
export function useComposerFocus(textareaRef: RefObject<HTMLTextAreaElement | null>, excerpt: unknown): void {
  useEffect(() => {
    if (excerpt) textareaRef.current?.focus()
  }, [excerpt, textareaRef])

  const draftsStarted = useChatStore((state) => state.draftsStarted)
  const [draftsSeen] = useState(draftsStarted)
  useEffect(() => {
    if (draftsStarted > draftsSeen && window.matchMedia?.('(pointer: fine)').matches) textareaRef.current?.focus()
  }, [draftsStarted, draftsSeen, textareaRef])

  const askFrameKey = useAskFrame((state) => state.frame?.key ?? null)
  useEffect(() => {
    if (askFrameKey !== null) textareaRef.current?.focus()
  }, [askFrameKey, textareaRef])
}
