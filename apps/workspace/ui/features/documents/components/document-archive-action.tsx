'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

export interface DocumentArchiveActionProps {
  filename?: string | null
  isPage?: boolean
  pending?: boolean
  onArchive: () => void
}

const CONSEQUENCES = ['listing', 'knowledge', 'kept', 'permanent'] as const

export function DocumentArchiveAction({
  filename,
  isPage = false,
  pending = false,
  onArchive,
}: DocumentArchiveActionProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const [asking, setAsking] = useState(false)
  const words = isPage ? 'lifecycle.archivePage' : 'lifecycle.archiveSection'

  return (
    <div data-testid="document-archive-action">
      <Button
        type="button"
        size="sm"
        variant="link"
        className="text-muted-foreground hover:text-foreground touch-target -ml-1 h-auto px-1 py-0.5 text-xs pointer-coarse:min-h-11"
        disabled={pending}
        aria-busy={pending}
        data-testid="document-lifecycle-archive"
        onClick={() => setAsking(true)}
      >
        {t(isPage ? 'preview.revision.rail.archivePage' : 'preview.revision.rail.archive')}
      </Button>

      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="warning"
        title={
          filename
            ? t(`${words}.confirmTitleNamed`, { filename })
            : t(`${words}.confirmTitle`)
        }
        description={
          <ul className="mt-1 space-y-1.5" data-testid="document-archive-consequences">
            {CONSEQUENCES.map((key) => (
              <li key={key} className="flex gap-2">
                <span aria-hidden className="text-muted-foreground select-none">
                  ·
                </span>
                <span>{t(`${words}.consequences.${key}`)}</span>
              </li>
            ))}
          </ul>
        }
        confirmLabel={t('lifecycle.actions.archive')}
        cancelLabel={t('lifecycle.comment.cancel')}
        pending={pending}
        confirmTestId="document-archive-confirm"
        onConfirm={() => {
          setAsking(false)
          onArchive()
        }}
      />
    </div>
  )
}
