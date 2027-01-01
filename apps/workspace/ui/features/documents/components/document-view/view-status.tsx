'use client'

import type { JSX } from 'react'
import { AlertCircle, RotateCcw, ShieldAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Arrival } from '@/components/motion/height-arrival'
import { cn } from '@/lib/utils'
import { isPageFile } from '../../document-kind'
import { dropFileSubject } from '../../lib/open-file-peek'
import { failedWithPreviousVersion, isFailedStatus, isSettlingStatus } from '../document-status'
import { isModelRead } from '../../lib/in-flight-wording'
import type { DocumentViewState } from './use-document-view-state'

type StatusTone = 'reading' | 'failed' | 'held'

const toneOf = (status: string | null | undefined): StatusTone | null =>
  status === 'quarantined' ? 'held' : isFailedStatus(status) ? 'failed' : isSettlingStatus(status) ? 'reading' : null

export function ViewStatus({ state }: { state: DocumentViewState }): JSX.Element | null {
  const { file, t } = state
  const tone = toneOf(file.status)
  const quiet = !tone || isModelRead(file.inFlight) || (tone === 'reading' && isPageFile(file))
  const sentence =
    tone === 'held'
      ? t('preview.heldTitle')
      : tone === 'reading'
        ? t('preview.peekIndexingHint')
        : failedWithPreviousVersion(file)
          ? t('preview.peekFailedPreviousVersionHint')
          : t('preview.peekFailedHint')
  return quiet ? null : (
    <div
      role="status"
      data-testid="document-view-status"
      data-tone={tone}
      className={cn(
        'mx-3 mb-2.5 flex shrink-0 items-start gap-2 rounded-control border px-3 py-2 text-xs',
        tone === 'failed' ? 'border-destructive/25 bg-destructive/[0.05]' : tone === 'held' ? 'border-warning bg-warning-subtle' : 'border-base bg-surface-sunken',
      )}
    >
      {tone === 'failed' ? (
        <AlertCircle className="text-destructive mt-0.5 size-3.5 shrink-0" aria-hidden />
      ) : tone === 'held' ? (
        <ShieldAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
      ) : (
        <Spinner size="xs" aria-hidden className="text-muted-foreground mt-0.5 shrink-0" />
      )}
      <p className="text-muted-foreground min-w-0 flex-1 text-pretty leading-snug">
        {sentence}
      </p>
      {tone !== 'reading' && (
        <button
          type="button"
          data-testid="document-view-status-details"
          onClick={() => state.setDetailsOpen(true)}
          className="text-foreground hover:bg-hover flex h-7 shrink-0 items-center rounded-full px-2 font-medium underline-offset-2 hover:underline pointer-coarse:h-11"
        >
          {t('preview.peekFailedAction')}
        </button>
      )}
    </div>
  )
}

export function ViewDownloadFailure({ state }: { state: DocumentViewState }): JSX.Element {
  const { actions, previewGone, previewMissing, t } = state
  return (
    <Arrival key={state.file.id} className="shrink-0">
      {actions.downloadFailed && (
        <div role="alert" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pb-2.5">
          <p className="text-destructive text-xs">
            {previewGone ? t('preview.gone') : previewMissing ? t('preview.fileMissing') : t('preview.downloadFailed')}
          </p>
          {previewGone ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="gap-1.5"
              data-attr="document-gone-dismiss"
              onClick={() => dropFileSubject({ cleared: t('preview.goneCleared'), undo: t('preview.goneUndo') })}
            >
              <X className="size-3.5" aria-hidden />
              {t('preview.goneAction')}
            </Button>
          ) : previewMissing ? null : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="gap-1.5"
              data-attr="document-download-retry"
              onClick={() => void actions.download()}
              disabled={actions.isDownloading}
            >
              <RotateCcw className="size-3.5" aria-hidden />
              {t('preview.tryAgain')}
            </Button>
          )}
        </div>
      )}
    </Arrival>
  )
}
