'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { ShieldOff, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { useHeldDecision } from '../hooks/use-held-decision'
import { RequestReviewButton } from './request-review-button'
import { DeleteDocumentDialog, type DocumentActions, type DocumentScope } from './document-actions'

export function HeldReview({
  documentId,
  scope,
  actions,
  onReleased,
}: {
  documentId: string
  scope: DocumentScope
  actions: DocumentActions
  onReleased: (status: string) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const tOrg = useTranslations(organizationCopy)
  const tc = useTranslations(commonCopy)
  const [releaseOpen, setReleaseOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const { access, retry, release } = useHeldDecision({ documentId, name: actions.name, decidedText: t('preview.heldDecided'), onReleased })

  if (access === 'failed') {
    return (
      <Button type="button" variant="secondary" size="sm" onClick={retry} data-testid="preview-held-retry">
        {tc('actions.retry')}
      </Button>
    )
  }
  if (access?.canAskForReview) {
    return <RequestReviewButton documentId={documentId} name={actions.name} testId="preview-held-request-review" />
  }
  if (!access?.canReview) return null

  return (
    <>
      <div className="flex flex-wrap items-center gap-2" data-testid="preview-held-review">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setReleaseOpen(true)}
          data-testid="preview-held-release"
        >
          {tOrg('quarantine.release')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setDeleteOpen(true)}
          disabled={actions.isDeleting}
          data-testid="preview-held-delete"
        >
          <Trash2 className="size-4" aria-hidden />
          {tOrg('quarantine.delete')}
        </Button>
      </div>
      <ConfirmDialog
        open={releaseOpen}
        onOpenChange={setReleaseOpen}
        title={tOrg('quarantine.releaseTitle', { name: actions.name })}
        description={tOrg('quarantine.releaseDescription')}
        confirmLabel={tOrg('quarantine.release')}
        cancelLabel={tc('actions.cancel')}
        tone="warning"
        icon={ShieldOff}
        confirmTestId="preview-held-release-confirm"
        onConfirm={release}
      />
      <DeleteDocumentDialog open={deleteOpen} onOpenChange={setDeleteOpen} scope={scope} actions={actions} />
    </>
  )
}
