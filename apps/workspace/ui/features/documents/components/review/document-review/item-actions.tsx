'use client'

import { undoable } from '@/components/ui/undo-toast'
import { useCallback, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { nextStepOf } from '../../../lib/review-balls'
import { reviewToast } from '../review-toaster'
import { runStep } from '../thread-card/ball-actions'

export interface ItemActions {
  /** E and the menu's "Next step": false when the reader has nothing to do with the item. */
  takeStep: (annotation: AnnotationView) => boolean
  /** Del: a proposal is dismissed, anything else the reader may delete asks first. */
  remove: (annotation: AnnotationView) => boolean
  dialog: ReactNode
}

export function useItemActions(review: DocumentReview): ItemActions {
  const t = useTranslations(filesCopy)
  const [deleting, setDeleting] = useState<AnnotationView | null>(null)

  const decide = useCallback(
    (current: AnnotationView, status: 'open' | 'resolved' | 'dismissed') => {
      const id = `review-decided-${current.id}`
      const held = review.decide(current, status, {
        onFailed: () => toast.error(t('review.actionFailed'), reviewToast()),
        onFinal: () => toast.dismiss(id),
      })
      if (!held) return
      toast(
        t(`review.decided.${status === 'open' ? 'accepted' : status}`, { number: current.number }),
        reviewToast({
          id,
          ...undoable(t('review.undo'), () => review.undoDecision(current.id)),
        })
      )
    },
    [review, t]
  )

  const takeStep = useCallback(
    (current: AnnotationView) => {
      const step = nextStepOf(current, { me: review.me, canDecide: review.canAnnotate })
      if (!step) return false
      if (step === 'accept') decide(current, 'open')
      else if (step === 'resolve' || step === 'confirm') decide(current, 'resolved')
      else void runStep(review, current, step).catch(() => toast.error(t('review.actionFailed'), reviewToast()))
      return true
    },
    [review, decide, t]
  )

  const remove = useCallback(
    (current: AnnotationView) => {
      if (current.status === 'proposed' && current.canEdit) {
        decide(current, 'dismissed')
        return true
      }
      if (!current.canDelete) return false
      setDeleting(current)
      return true
    },
    [decide]
  )

  const dialog = (
    <ConfirmDialog
      open={deleting !== null}
      onOpenChange={(open) => !open && setDeleting(null)}
      title={t('review.deleteConfirm', { number: deleting?.number ?? 0 })}
      confirmLabel={t('review.delete')}
      cancelLabel={t('annotations.cancel')}
      onConfirm={async () => {
        if (!deleting) return
        try {
          await review.remove(deleting.id)
        } catch {
          toast.error(t('review.actionFailed'), reviewToast())
        }
      }}
    />
  )

  return { takeStep, remove, dialog }
}
