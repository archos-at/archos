'use client'

import { useMemo, useRef } from 'react'
import type { DraftText } from './use-draft-work'

export interface ReplyTexts {
  of: (annotationId: string) => DraftText | null
  keep: (annotationId: string, text: DraftText) => void
  letGo: (annotationId: string) => void
}

/** Replies begun and not sent, by annotation: closing a card keeps them for as long as the document is open. */
export function useReplyTexts(): ReplyTexts {
  const texts = useRef(new Map<string, DraftText>())
  return useMemo(
    () => ({
      of: (annotationId) => texts.current.get(annotationId) ?? null,
      keep: (annotationId, text) => {
        if (text.body.trim() === '') texts.current.delete(annotationId)
        else texts.current.set(annotationId, text)
      },
      letGo: (annotationId) => void texts.current.delete(annotationId),
    }),
    []
  )
}
