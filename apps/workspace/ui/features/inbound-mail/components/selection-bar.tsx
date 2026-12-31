'use client'

import { Arrival } from '@/components/motion/height-arrival'
import type { JSX } from 'react'
import { useId } from 'react'
import { CircleAlert, X } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import type { IncompleteReason } from '@/lib/inbound-mail/inbound-mail-wire'
import { inboundMailCopy } from '@/i18n/namespaces/inbound-mail'

export type BulkBlock = { reason: IncompleteReason | 'too_many'; count: number } | null

export interface SelectionBarProps {
  count: number
  fileCount?: number
  block: BulkBlock
  max: number
  dismissing: boolean
  onFile: () => void
  onDismiss: () => void
  onClear: () => void
}

export function SelectionBar({ count, fileCount = count, block, max, dismissing, onFile, onDismiss, onClear }: SelectionBarProps): JSX.Element {
  const t = useTranslations(inboundMailCopy)
  const whyId = useId()
  const reason = block ? t(`bulk.blocked.${block.reason}`, { count: block.count, max }) : null
  return (
    <div
      role="toolbar"
      aria-label={t('bulk.selected', { count })}
      data-testid="inbound-mail-selection-bar"
      className="flex flex-col gap-1.5"
    >
      {/* Two rows on purpose: in the list's width the count, the reason and both actions in one row wrap a button alone. */}
      <div className="flex items-center gap-1">
        <Button type="button" variant="ghost" size="icon" className="-ml-2 size-8" aria-label={t('bulk.clear')} onClick={onClear} data-testid="selection-clear">
          <X className="size-4" aria-hidden />
        </Button>
        <span className="text-sm font-medium tabular-nums">
          {t('bulk.selected', { count })}
        </span>
      </div>
      {/* Why „Ablegen“ is off is said in words under the count, not behind an ⓘ a finger has to find. */}
      <Arrival>
        {reason && (
          <p className="text-muted-foreground flex items-start gap-1.5 text-xs text-pretty" id={whyId} data-testid="selection-why">
            <CircleAlert className="text-warning mt-px size-3.5 shrink-0" aria-hidden />
            <span>{reason}</span>
          </p>
        )}
      </Arrival>
      {/* The secondary, then the primary at the end, 12px apart, as in Dateien's selection bar and the decision bar. */}
      <div className="flex items-center gap-3">
        <BusyButton
          type="button"
          size="sm"
          variant="secondary"
          busy={dismissing}
          busyLabel={t('bar.dismissBusy')}
          disabled={count === 0}
          onClick={onDismiss}
          data-testid="selection-dismiss"
        >
          {t('bulk.dismiss')}
        </BusyButton>
        <Button
          type="button"
          size="sm"
          disabled={count === 0 || block !== null || dismissing}
          aria-describedby={reason ? whyId : undefined}
          onClick={onFile}
          className="min-w-0 flex-1"
          data-testid="selection-file"
        >
          {fileCount < count ? t('bulk.fileSome', { count: fileCount }) : t('bulk.fileSuggested')}
        </Button>
      </div>
    </div>
  )
}
