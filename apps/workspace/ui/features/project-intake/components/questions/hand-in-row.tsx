'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import { FileUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFileDragDrop, type DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { withZipAccepted } from '@/features/documents/lib/zip-types'
import { withProjectFormatsAccepted } from '@/features/documents/validation'
import { useTranslations } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import { cn } from '@/lib/utils'
import { useAppConfig } from '@/shared/context'

export function HandInRow({
  where,
  ask,
  label,
  onFiles,
  onHandedIn,
  disabled = false,
}: {
  where: string | null
  ask?: string | null
  label: string
  onFiles: (files: File[], info?: DropInfo) => void
  onHandedIn?: () => void
  disabled?: boolean
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const input = useRef<HTMLInputElement>(null)
  const accepted = withProjectFormatsAccepted(withZipAccepted(useAppConfig().fileUpload.acceptedTypes))
  const take = (files: File[], info?: DropInfo): void => {
    if (info) onFiles(files, info)
    else onFiles(files)
    onHandedIn?.()
  }
  const { isDragging, dragHandlers } = useFileDragDrop({ onDrop: take, disabled, acceptZip: true, projectFolder: true })
  const pick = (): void => input.current?.click()

  return (
    <div
      {...dragHandlers}
      data-testid="document-hand-in"
      data-dragging={isDragging || undefined}
      className={cn(
        'border-border bg-background/60 flex items-center gap-3 rounded-xl border-[1.5px] border-dashed px-4 py-3.5',
        'transition-colors duration-quick ease-out motion-reduce:transition-none',
        isDragging && 'border-primary bg-primary/5'
      )}
    >
      <FileUp className="text-muted-foreground size-[18px] shrink-0" aria-hidden />
      <p className="text-muted-foreground hidden min-w-0 flex-1 text-[13px] leading-snug md:block">
        {ask ? (
          <span className="text-foreground" data-testid="document-hand-in-ask">
            {ask}
          </span>
        ) : (
          <>
            {where ? (
              <>
                {t('handIn.where')} <span className="text-foreground font-medium">{where}</span>.{' '}
              </>
            ) : null}
            {t('handIn.drop')}
          </>
        )}
      </p>
      {/* On a phone the row is one target of at least 44px: what to hand in, and why. */}
      <button data-attr="intake-pick"
        type="button"
        className="flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center py-1 text-left md:hidden"
        disabled={disabled}
        aria-label={t('handIn.pickAria', { label })}
        onClick={pick}
      >
        <span className="text-[15px] font-medium">{t('handIn.pick')}</span>
        {ask ? (
          <span className="text-muted-foreground text-[13px] leading-snug" data-testid="document-hand-in-ask-phone">
            {ask}
          </span>
        ) : (
          where && <span className="text-muted-foreground text-[13px]">{t('handIn.wherePhone', { where })}</span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={accepted}
        className="hidden"
        disabled={disabled}
        data-testid="document-hand-in-input"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length > 0) take(files)
        }}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="hidden h-8 shrink-0 text-[13px] font-normal md:inline-flex"
        disabled={disabled}
        aria-label={t('handIn.pickAria', { label })}
        onClick={pick}
      >
        {t('handIn.pick')}
      </Button>
    </div>
  )
}
