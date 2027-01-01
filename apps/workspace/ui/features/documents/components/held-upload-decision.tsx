'use client'

import { useState, type JSX } from 'react'
import { Eye, ShieldCheck, ShieldOff } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { CONTROL_HEIGHT } from '@/components/ui/control-height'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { uploadBatchesCopy } from '@/i18n/namespaces/upload-batches'
import { cn } from '@/lib/utils'
import { useHeldDecision } from '../hooks/use-held-decision'
import { RequestReviewButton } from './request-review-button'

export interface HeldUploadDecisionProps {
  documentId: string
  name: string
  onReleased?: (status: string) => void
  onView?: () => void
  className?: string
  askTestId: string
  allowTestId: string
}

export function HeldUploadDecision({
  documentId,
  name,
  onReleased,
  onView,
  className,
  askTestId,
  allowTestId,
}: HeldUploadDecisionProps): JSX.Element | null {
  const t = useTranslations(uploadBatchesCopy)
  const tOrg = useTranslations(organizationCopy)
  const tc = useTranslations(commonCopy)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const { access, retry, release, released, decidedElsewhere } = useHeldDecision({
    documentId,
    name,
    decidedText: tOrg('quarantine.changed'),
    onReleased,
  })

  if (released) {
    return (
      <p
        className={cn('text-muted-foreground animate-text-lands text-xs leading-snug', className)}
        data-testid={`${allowTestId}-done`}
      >
        {t('summary.files.allowedAnyway')}
      </p>
    )
  }
  if (decidedElsewhere) return null
  if (access === null) {
    return <span aria-hidden className={cn('block', CONTROL_HEIGHT.sm, className)} data-testid={`${allowTestId}-loading`} />
  }
  if (access === 'failed') {
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className={cn('arrives', className)}
        onClick={retry}
        data-testid={`${allowTestId}-retry`}
      >
        {tc('actions.retry')}
      </Button>
    )
  }
  if (access.canAskForReview) {
    return (
      <RequestReviewButton
        documentId={documentId}
        name={name}
        className={cn('arrives', className)}
        testId={askTestId}
      />
    )
  }
  if (!access.canReview) return null

  return (
    <>
      {onView && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className={cn('arrives', className)}
          onClick={onView}
          data-testid={`${allowTestId}-view`}
        >
          <Eye className="size-4" aria-hidden />
          {t('summary.files.viewFinding')}
        </Button>
      )}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className={cn('arrives', className)}
        onClick={() => setConfirmOpen(true)}
        data-testid={allowTestId}
      >
        <ShieldCheck className="size-4" aria-hidden />
        {t('summary.files.allowAnyway')}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('summary.files.allowAnywayTitle', { name })}
        description={t('summary.files.allowAnywayDescription')}
        confirmLabel={t('summary.files.allowAnyway')}
        cancelLabel={tc('actions.cancel')}
        tone="warning"
        icon={ShieldOff}
        confirmTestId={`${allowTestId}-confirm`}
        onConfirm={release}
      />
    </>
  )
}
