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
import { isFiledMail } from '@/shared/config/project-formats'
import { useHeldDecision } from '../hooks/use-held-decision'
import { RequestReviewButton } from './request-review-button'
import { DeleteDocumentDialog, type DocumentActions, type DocumentScope } from './document-actions'

export function HeldReview({
  documentId,
  scope,
  actions,
  onReleased,
  intro,
}: {
  documentId: string
  scope: DocumentScope
  actions: DocumentActions
  onReleased: (status: string) => void
  /** Said above the actions, for a file whose status does not say that it waits. */
  intro?: string
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const tOrg = useTranslations(organizationCopy)
  const tc = useTranslations(commonCopy)
  const [releaseOpen, setReleaseOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const { access, retry, release, released } = useHeldDecision({ documentId, name: actions.name, decidedText: t('preview.heldDecided'), onReleased })

  if (access === 'failed') {
    return (
      <Button type="button" variant="secondary" size="sm" onClick={retry} data-testid="preview-held-retry">
        {tc('actions.retry')}
      </Button>
    )
  }
  const said = intro && <p className="text-muted-foreground mb-2 text-pretty text-sm">{intro}</p>
  if (access?.canAskForReview && !released) {
    return (
      <>
        {said}
        <RequestReviewButton documentId={documentId} name={actions.name} testId="preview-held-request-review" />
      </>
    )
  }
  if (!access?.canReview) return null

  return (
    <>
      {!released && (
        <>
          {said}
          <div className="arrives flex flex-wrap items-center gap-2" data-testid="preview-held-review">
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
        </>
      )}
      <ConfirmDialog
        open={releaseOpen}
        onOpenChange={setReleaseOpen}
        title={tOrg('quarantine.releaseTitle', { name: actions.name })}
        description={tOrg(isFiledMail(actions.name) ? 'quarantine.releaseMailDescription' : 'quarantine.releaseDescription')}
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
