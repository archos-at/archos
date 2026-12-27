'use client'

import { useCallback } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AnnotationView } from '@/lib/annotations/types'
import { clearReviewParams, setReviewParams, type ReviewSpot } from '../../../lib/open-review'
import { reviewToast } from '../review-toaster'

export function useCopyText(): (text: string) => void {
  const t = useTranslations(filesCopy)
  return useCallback(
    (text: string) => {
      if (!navigator.clipboard) {
        toast.error(t('review.linkCopyFailed'), reviewToast())
        return
      }
      void navigator.clipboard
        .writeText(text)
        .then(() => toast.success(t('review.linkCopied'), reviewToast()))
        .catch(() => toast.error(t('review.linkCopyFailed'), reviewToast()))
    },
    [t]
  )
}

export function useCopyLink({ popoutHref, documentId }: { popoutHref: string | null; documentId: string }) {
  const copyText = useCopyText()
  const copyLink = useCallback(
    (target: AnnotationView | ReviewSpot) => {
      const url = new URL(popoutHref ?? window.location.href, window.location.href)
      clearReviewParams(url.searchParams)
      const link = 'id' in target ? { documentId: target.documentId, annotationId: target.id } : { documentId, spot: target }
      setReviewParams(url.searchParams, link, { withDocument: true })
      copyText(url.toString())
    },
    [copyText, popoutHref, documentId]
  )
  return { copyText, copyLink }
}
