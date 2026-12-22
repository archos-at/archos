'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { DraftMention } from '@/lib/mentions/mention-text'
import { isSamePerson, pageOwner } from '@/shared/session/page-owner'
import { whoIsSignedIn } from '@/shared/session/who-is-signed-in'
import { reviewToast } from '../components/review/review-toaster'
import { draftsLeftOpen, type DraftLeftOpen, type DraftPutAway } from '../lib/drafts-left-open'
import type { ReviewDraft } from '../lib/review-types'
import { useAnnotationPhotos, type AnnotationPhotos } from './use-annotation-photos'

export const DRAFT_UNDO_MS = 10_000

export interface DraftText {
  body: string
  mentions: readonly DraftMention[]
}

export interface DraftWork {
  photos: AnnotationPhotos
  text: () => DraftText | null
  write: (text: DraftText) => void
  /** Changes when another draft's words belong in the field. */
  turn: number
}

const wordsOf = (draft: ReviewDraft, text: DraftText | null): boolean => {
  const body = (text?.body ?? draft.body ?? '').trim()
  return draft.answer ? body !== (draft.body ?? '').trim() : body !== ''
}

/** The draft of a new Anmerkung with its words and photos: closing it can be taken back, leaving the document keeps it. */
export function useDraftWork(documentId: string) {
  const t = useTranslations(filesCopy)
  const [draft, show] = useState<ReviewDraft | null>(null)
  const [turn, setTurn] = useState(0)
  const open = useRef<{ draft: ReviewDraft | null; text: DraftText | null; sending: Promise<boolean> | null }>({ draft: null, text: null, sending: null })
  const undo = useRef<{ away: DraftPutAway; toastId: string | number } | null>(null)
  const photosNow = useRef<AnnotationPhotos | null>(null)

  const endUndo = useCallback((away: DraftPutAway) => {
    if (undo.current?.away !== away) return
    undo.current = null
    photosNow.current?.letGo(away.photos)
  }, [])

  const lift = useCallback((): DraftPutAway | null => {
    const { draft: current, text } = open.current
    open.current = { draft: null, text: null, sending: null }
    const photos = photosNow.current?.putAway() ?? []
    return current && (photos.length > 0 || wordsOf(current, text)) ? { draft: current, text, photos } : null
  }, [])

  const leave = useCallback(
    (left: DraftLeftOpen) => {
      draftsLeftOpen.set(documentId, left)
      void left.sending?.then((written) => {
        left.sending = null
        if (!written || draftsLeftOpen.get(documentId) !== left) return
        draftsLeftOpen.delete(documentId)
        photosNow.current?.letGo(left.photos)
      })
    },
    [documentId]
  )

  useEffect(
    () => () => {
      const last = undo.current
      if (last) {
        endUndo(last.away)
        toast.dismiss(last.toastId)
      }
      const { sending } = open.current
      const left = lift()
      if (left && !left.draft.answer) leave({ ...left, owner: pageOwner(), sending })
      else if (left) photosNow.current?.letGo(left.photos)
    },
    [endUndo, leave, lift]
  )

  const photos = useAnnotationPhotos(documentId)
  useEffect(() => {
    photosNow.current = photos
  }, [photos])

  const putBack = useCallback((away: DraftPutAway) => {
    open.current = { draft: away.draft, text: away.text, sending: null }
    photosNow.current?.takeBack(away.photos)
    setTurn((current) => current + 1)
    show(away.draft)
  }, [])

  const setDraft = useCallback(
    (next: ReviewDraft | null) => {
      const now = open.current
      if (now.sending) return
      const sameWork = next !== null && now.draft !== null && next.answer?.messageId === now.draft.answer?.messageId
      if (!sameWork) {
        const away = lift()
        if (away) {
          const last = undo.current
          if (last) {
            endUndo(last.away)
            toast.dismiss(last.toastId)
          }
          const toastId = toast(
            t('review.draftDiscarded'),
            reviewToast({
              duration: DRAFT_UNDO_MS,
              onAutoClose: () => endUndo(away),
              onDismiss: () => endUndo(away),
              action: {
                label: t('review.draftBringBack'),
                onClick: () => {
                  if (undo.current?.away !== away) return
                  undo.current = null
                  setDraftRef.current(null)
                  putBack(away)
                },
              },
            })
          )
          undo.current = { away, toastId }
        }
      }
      open.current.draft = next
      show(next)
    },
    [endUndo, lift, putBack, t]
  )
  const setDraftRef = useRef(setDraft)
  useEffect(() => {
    setDraftRef.current = setDraft
  }, [setDraft])

  const sent = useCallback(() => {
    open.current = { draft: null, text: null, sending: null }
    show(null)
  }, [])

  const sendDraft = useCallback(async <T,>(write: () => Promise<T>): Promise<T> => {
    const writing = write()
    open.current.sending = writing.then(
      () => true,
      () => false
    )
    try {
      return await writing
    } finally {
      open.current.sending = null
    }
  }, [])

  /** The draft's words went to the agent as a question; photos cannot go along and stay to be brought back. */
  const askedWith = useCallback(
    (question: string) => {
      if (open.current.text?.body.trim() === question.trim() && photosNow.current?.drafts.length === 0) sent()
      else setDraft(null)
    },
    [sent, setDraft]
  )

  const comeBack = useCallback(() => {
    const left = draftsLeftOpen.get(documentId)
    if (!left) return
    let cancelled = false
    const bringHome = async (): Promise<void> => {
      await left.sending
      const now = left.owner ? await whoIsSignedIn() : null
      if (cancelled || now === 'unknown' || draftsLeftOpen.get(documentId) !== left || open.current.draft) return
      draftsLeftOpen.delete(documentId)
      if (now === null || (left.owner && isSamePerson(now, left.owner))) putBack(left)
      else photosNow.current?.letGo(left.photos)
    }
    void bringHome()
    return () => {
      cancelled = true
    }
  }, [documentId, putBack])

  const text = useCallback(() => open.current.text, [])
  const write = useCallback((next: DraftText) => {
    if (open.current.draft) open.current.text = next
  }, [])

  const work = useMemo<DraftWork>(() => ({ photos, text, write, turn }), [photos, text, write, turn])
  return { draft, setDraft, sent, sendDraft, askedWith, comeBack, work }
}
