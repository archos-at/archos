import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { DocumentReview, ReviewDraft } from '../../hooks/use-document-review'
import { dropHeldAnswerDraft, useHeldAnswerDraft, type HeldAnswerDraft } from '../../answer-draft'

const draftAt = ({ place, body, answer }: HeldAnswerDraft & { place: NonNullable<HeldAnswerDraft['place']> }): ReviewDraft => ({
  ...place,
  body,
  answer,
})

export function useAnswerDraftHold(review: DocumentReview, documentId: string): DocumentReview {
  const held = useHeldAnswerDraft((state) => (state.held?.documentId === documentId ? state.held : null))
  const { load, writable, revisions, setDraft, setTool, tool } = review
  const { isCurrent, backToCurrent } = revisions
  const armed = useRef<number | null>(null)
  const pointing = useRef(false)
  const waitsForClick = held !== null && held.place === null && armed.current === held.key

  useEffect(() => {
    if (!held || load !== 'ready' || armed.current === held.key) return
    if (writable && !isCurrent) return backToCurrent()
    armed.current = held.key
    if (!writable) dropHeldAnswerDraft()
    else if (held.place) {
      setDraft(draftAt({ ...held, place: held.place }))
      dropHeldAnswerDraft()
    } else {
      pointing.current = false
      setTool('point')
    }
  }, [held, load, writable, isCurrent, backToCurrent, setDraft, setTool])

  useEffect(() => {
    if (!waitsForClick) return
    if (tool === 'point') pointing.current = true
    else if (pointing.current) dropHeldAnswerDraft()
  }, [waitsForClick, tool])

  const placeHeld = useCallback(
    (next: ReviewDraft | null) => {
      if (!next || !held || !waitsForClick || next.answer || next.viewpoint) return setDraft(next)
      dropHeldAnswerDraft()
      setDraft({ ...next, body: held.body, answer: held.answer })
    },
    [held, waitsForClick, setDraft]
  )

  return useMemo(() => (waitsForClick ? { ...review, setDraft: placeHeld } : review), [review, waitsForClick, placeHeld])
}
