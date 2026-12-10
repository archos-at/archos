'use client'

import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ShieldOff, Trash2 } from 'lucide-react'
import { ApiRequestError } from '@/adapters/api/api-error'
import { getQuarantineReviewAccess, releaseQuarantinedDocument, type QuarantineReviewAccess } from '@/adapters/api/upload-screening-client'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import { organizationCopy } from '@/i18n/namespaces/organization'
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
  const [access, setAccess] = useState<QuarantineReviewAccess | null>(null)
  const [releaseOpen, setReleaseOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    getQuarantineReviewAccess(documentId, controller.signal)
      .then(setAccess)
      .catch(() => {
        if (!controller.signal.aborted) setAccess({ canReview: false, canAskForReview: false })
      })
    return () => controller.abort()
  }, [documentId])

  const release = async (): Promise<void> => {
    try {
      const { status } = await releaseQuarantinedDocument(documentId)
      notifyDocumentsChanged()
      toast.success(tOrg('quarantine.released', { name: actions.name }))
      onReleased(status)
    } catch (error) {
      const decided = error instanceof ApiRequestError && (error.status === 409 || error.status === 404)
      if (decided) notifyDocumentsChanged()
      toast.error(decided ? t('preview.heldDecided') : tOrg('quarantine.releaseError'))
    }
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
