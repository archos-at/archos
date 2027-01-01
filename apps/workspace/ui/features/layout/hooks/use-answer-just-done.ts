import { useEffect, useRef, useState } from 'react'

export const ANSWER_DONE_NOTE_MS = 4_000

/** True for a moment after the running answer of the open chat has come to its end. */
export function useAnswerJustDone(turnLive: boolean, hasAnswer: boolean, conversationId: string | undefined): boolean {
  const [doneIn, setDoneIn] = useState<string | undefined>(undefined)
  const before = useRef({ turnLive, conversationId })
  useEffect(() => {
    const ended = before.current.turnLive && !turnLive && before.current.conversationId === conversationId
    before.current = { turnLive, conversationId }
    setDoneIn(ended && hasAnswer ? conversationId : undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the end of a turn sets it off
  }, [turnLive, conversationId])
  useEffect(() => {
    if (doneIn === undefined) return
    const timer = setTimeout(() => setDoneIn(undefined), ANSWER_DONE_NOTE_MS)
    return () => clearTimeout(timer)
  }, [doneIn])
  return doneIn !== undefined && doneIn === conversationId
}
