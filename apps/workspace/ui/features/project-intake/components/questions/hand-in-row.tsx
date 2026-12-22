'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { DEFAULT_ACCEPTED_FILE_TYPES } from '@/features/documents/constants'
import { useFileDragDrop, type DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { withZipAccepted } from '@/features/documents/lib/zip-types'
import { useTranslations } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import { cn } from '@/lib/utils'
import { useAppConfig } from '@/shared/context'

export function HandInRow({
  where,
  label,
  onFiles,
  onHandedIn,
  disabled = false,
}: {
  where: string | null
  label: string
  onFiles: (files: File[], info?: DropInfo) => void
  onHandedIn?: () => void
  disabled?: boolean
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const input = useRef<HTMLInputElement>(null)
  const accepted = withZipAccepted(useAppConfig().fileUpload?.acceptedTypes ?? DEFAULT_ACCEPTED_FILE_TYPES)
  const take = (files: File[], info?: DropInfo): void => {
    if (info) onFiles(files, info)
    else onFiles(files)
    onHandedIn?.()
  }
  const { isDragging, dragHandlers } = useFileDragDrop({ onDrop: take, disabled, acceptZip: true })

  return (
    <div
      {...dragHandlers}
      data-testid="document-hand-in"
      data-dragging={isDragging || undefined}
      className={cn(
        'border-strong bg-background/40 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-surface border border-dashed p-4',
        'transition-colors duration-quick ease-out motion-reduce:transition-none',
        isDragging && 'border-foreground bg-hover'
      )}
    >
      <TitleBlockSketch />
      <div className="min-w-0 flex-1 basis-48">
        {where && (
          <p className="text-pretty text-[15px] font-medium" data-testid="document-hand-in-where">
            {t('handIn.where', { where })}
          </p>
        )}
        <p className="text-muted-foreground text-pretty text-sm">{t('handIn.drop')}</p>
      </div>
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
        data-attr="intake-pick"
        type="button"
        variant="secondary"
        className="shrink-0 px-4 max-md:h-11 max-md:w-full"
        disabled={disabled}
        aria-label={t('handIn.pickAria', { label })}
        onClick={() => input.current?.click()}
      >
        {t('handIn.pick')}
      </Button>
    </div>
  )
}

function TitleBlockSketch(): JSX.Element {
  return (
    <svg viewBox="0 0 48 34" className="text-muted-foreground h-[34px] w-12 shrink-0 max-md:hidden" fill="none" stroke="currentColor" aria-hidden>
      <rect x="0.5" y="0.5" width="47" height="33" rx="1.5" />
      <path d="M6 7h17v12H6zM28 7h5v7h-5zM6 25h10" />
      <path d="M30 21h13v9H30z" className="text-warning" fill="currentColor" stroke="none" />
    </svg>
  )
}
