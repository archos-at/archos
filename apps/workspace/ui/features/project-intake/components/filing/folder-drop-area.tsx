'use client'

import type { JSX, ReactNode } from 'react'
import { Folder, FolderUp, Lock, ShieldCheck } from 'lucide-react'
import { SectionLabel } from '@/components/ui/section-label'
import { FileDropOverlay } from '@/features/documents/components/file-drop-overlay'
import { useFileDragDrop, type DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { useTranslations } from '@/i18n'
import { intakeFilingStepCopy } from '@/i18n/namespaces/intake-filing-step'
import { cn } from '@/lib/utils'

const BEFORE = [
  { key: 'tree', icon: Folder },
  { key: 'sensitive', icon: ShieldCheck },
  { key: 'access', icon: Lock },
] as const

export function FolderDropTarget({
  onFiles,
  disabled = false,
  className,
  children,
}: {
  onFiles: (files: File[], info: DropInfo) => void
  disabled?: boolean
  className?: string
  children: ReactNode
}): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  const { isDragging, isUnsupportedDrag, dragHandlers } = useFileDragDrop({
    onDrop: onFiles,
    disabled,
    acceptZip: true,
  })
  return (
    <div className={cn('relative', className)} {...dragHandlers}>
      <FileDropOverlay
        show={isDragging}
        isUnsupported={isUnsupportedDrag}
        uploadLabel={t('choose.dropOverlay')}
        unsupportedLabel={t('choose.unsupportedOverlay')}
        testId="filing-drop-overlay"
      />
      {children}
    </div>
  )
}

export function FolderDropArea({
  onFiles,
  onPickFolder,
  onPickFiles,
  disabled,
}: {
  onFiles: (files: File[], info: DropInfo) => void
  onPickFolder: () => void
  onPickFiles: () => void
  disabled: boolean
}): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  return (
    <div data-testid="intake-upload-zone">
      <FolderDropTarget onFiles={onFiles} disabled={disabled}>
        <div className="border-strong bg-desk flex min-h-72 flex-col items-center justify-center gap-5 rounded-overlay border border-dashed p-6 md:min-h-[min(540px,calc(100dvh-20rem))]">
          <button data-attr="intake-pick-folder"
            type="button"
            onClick={onPickFolder}
            disabled={disabled}
            className="group focus-visible:ring-ring/60 flex max-w-sm flex-col items-center rounded-surface p-3 text-center focus-visible:ring-2 disabled:opacity-60"
          >
            <span className="bg-hover group-hover:bg-selected flex size-16 items-center justify-center rounded-full transition-colors">
              <FolderUp className="size-7" strokeWidth={1.5} aria-hidden />
            </span>
            <span className="mt-6 text-balance text-[22px] font-medium leading-tight">{t('choose.title')}</span>
            <span className="text-muted-foreground mt-2 text-pretty text-[15px]">{t('choose.description')}</span>
          </button>
          <button data-attr="intake-pick-files"
            type="button"
            onClick={onPickFiles}
            disabled={disabled}
            className="text-muted-foreground hover:text-foreground touch-target text-sm underline underline-offset-4"
          >
            {t('choose.pickFiles')}
          </button>
        </div>
      </FolderDropTarget>
    </div>
  )
}

export function BeforeUpload(): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  return (
    <section aria-labelledby="filing-before" data-testid="filing-before">
      <SectionLabel as="h2" id="filing-before" className="pb-3">
        {t('before.heading')}
      </SectionLabel>
      <ul>
        {BEFORE.map(({ key, icon: Icon }) => (
          <li key={key} className="border-border flex gap-3.5 border-t py-4">
            <Icon className="mt-0.5 size-[18px] shrink-0" aria-hidden />
            <div className="min-w-0">
              <p className="text-[15px] font-medium">{t(`before.${key}.title`)}</p>
              <p className="text-muted-foreground mt-0.5 text-pretty text-sm">{t(`before.${key}.body`)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
