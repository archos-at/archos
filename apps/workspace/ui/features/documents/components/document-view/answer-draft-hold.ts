import { useCallback, useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { DocumentReview, ReviewDraft } from '../../hooks/use-document-review'
import { dropHeldAnswerDraft, forgetAnswerSet, useHeldAnswerDraft, type HeldAnswerDraft } from '../../answer-draft'

const draftAt = ({ place, body, answer }: HeldAnswerDraft & { place: NonNullable<HeldAnswerDraft['place']> }): ReviewDraft => ({
  ...place,
  body,
  answer,
})

export function useAnswerDraftHold(review: DocumentReview, documentId: string): DocumentReview {
  const t = useTranslations(filesCopy)
  const held = useHeldAnswerDraft((state) => (state.held?.documentId === documentId ? state.held : null))
  const { load, writable, revisions, draft, setDraft, setTool, tool } = review
  const { isCurrent, backToCurrent } = revisions
  const armed = useRef<number | null>(null)
  const pointing = useRef(false)
  const waitsForClick = held !== null && held.place === null && armed.current === held.key
  const ownDraftOpen = draft !== null && !draft.answer

  useEffect(() => {
    if (!held || load !== 'ready' || armed.current === held.key) return
    if (writable && !isCurrent) return backToCurrent()
    armed.current = held.key
    if (!writable) dropHeldAnswerDraft()
    else if (ownDraftOpen) {
      dropHeldAnswerDraft()
      toast(t('review.answerDraft.draftOpen'))
    } else if (held.place) {
      setDraft(draftAt({ ...held, place: held.place }))
      dropHeldAnswerDraft()
    } else {
      pointing.current = false
      setTool('point')
    }
  }, [held, load, writable, isCurrent, backToCurrent, ownDraftOpen, setDraft, setTool, t])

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

export function useBroughtAnswerMark(review: DocumentReview, bring: (annotationId: string) => void, documentId: string): void {
  const t = useTranslations(filesCopy)
  const bringing = useHeldAnswerDraft((state) => (state.bringing?.documentId === documentId ? state.bringing : null))
  const { load, annotations } = review
  useEffect(() => {
    if (!bringing || load !== 'ready') return
    useHeldAnswerDraft.setState({ bringing: null })
    if (annotations.some((annotation) => annotation.id === bringing.set.id)) return bring(bringing.set.id)
    forgetAnswerSet(bringing.messageId, documentId)
    toast(t('review.answerDraft.setGone', { number: bringing.set.number }))
  }, [bringing, load, annotations, bring, documentId, t])
}
