import { useCallback, useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { DocumentReview, ReviewDraft } from '../../hooks/use-document-review'
import { dropHeldAnswerDraft, forgetAnswerSet, letGoOfAnswerFor, useHeldAnswerDraft, type HeldAnswerDraft } from '../../answer-draft'
import { draftInTheWay, useDraftWritten } from '../review/thread-card/draft-written'

const draftAt = ({ place, body, answer }: HeldAnswerDraft & { place: NonNullable<HeldAnswerDraft['place']> }): ReviewDraft => ({
  ...place,
  body,
  answer,
})

function useLetGoWithTheView(documentId: string, load: DocumentReview['load']): void {
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (load === 'error') letGoOfAnswerFor(documentId)
  }, [load, documentId])
  useEffect(() => {
    shown.current = documentId
    return () => {
      shown.current = null
      queueMicrotask(() => {
        if (shown.current !== documentId) letGoOfAnswerFor(documentId)
      })
    }
  }, [documentId])
}

export function useAnswerDraftHold(review: DocumentReview, documentId: string): DocumentReview {
  const t = useTranslations(filesCopy)
  const held = useHeldAnswerDraft((state) => (state.held?.documentId === documentId ? state.held : null))
  const { load, writable, revisions, draft, setDraft, setTool, tool } = review
  const { isCurrent, backToCurrent } = revisions
  const armed = useRef<number | null>(null)
  const pointing = useRef(false)
  const waitsForClick = held !== null && held.place === null
  const ownDraftOpen = draftInTheWay(draft, useDraftWritten(documentId), held?.answer.messageId ?? null)
  const draftShown = draft !== null
  useLetGoWithTheView(documentId, load)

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
      if (draftShown) setDraft(null)
      pointing.current = false
      setTool('point')
    }
  }, [held, load, writable, isCurrent, backToCurrent, ownDraftOpen, draftShown, setDraft, setTool, t])

  useEffect(() => {
    if (!waitsForClick || armed.current !== held?.key) return
    if (tool === 'point') pointing.current = true
    else if (pointing.current) dropHeldAnswerDraft()
  }, [waitsForClick, tool, held])

  const placeHeld = useCallback(
    (next: ReviewDraft | null) => {
      if (!next || !held || !waitsForClick || next.answer || next.viewpoint) return setDraft(next)
      dropHeldAnswerDraft()
      if (!next.body?.trim()) return setDraft({ ...next, body: held.body, answer: held.answer })
      setTool('select')
      setDraft(next)
    },
    [held, waitsForClick, setDraft, setTool]
  )

  return useMemo(() => (waitsForClick ? { ...review, setDraft: placeHeld } : review), [review, waitsForClick, placeHeld])
}

export function useBroughtAnswerMark(review: DocumentReview, bring: (annotationId: string) => void, documentId: string): void {
  const t = useTranslations(filesCopy)
  const bringing = useHeldAnswerDraft((state) => (state.bringing?.documentId === documentId ? state.bringing : null))
  const { load, annotations, revisions, meeting, draft } = review
  const { isCurrent, backToCurrent } = revisions
  const inTheWay = draftInTheWay(draft, useDraftWritten(documentId), bringing?.messageId ?? null)
  const hiding = meeting.hiding
  useEffect(() => {
    if (!bringing || load !== 'ready') return
    const { set, messageId } = bringing
    if (!inTheWay && !isCurrent) return backToCurrent()
    useHeldAnswerDraft.setState({ bringing: null })
    if (inTheWay) toast(t('review.answerDraft.draftOpenToBring', { number: set.number }))
    else if (annotations.some((annotation) => annotation.id === set.id)) bring(set.id)
    else if (hiding) toast(t('review.answerDraft.setHidden', { number: set.number }))
    else {
      forgetAnswerSet(messageId, documentId)
      toast(t('review.answerDraft.setGone', { number: set.number }))
    }
  }, [bringing, load, inTheWay, isCurrent, backToCurrent, annotations, hiding, bring, documentId, t])
}
