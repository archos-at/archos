import type { JSX } from 'react'
import { CountPill } from '@/components/ui/count-pill'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { effectiveAction } from '../../lib/effective-action'
import type { FolderUploadPlan, PlannedFile } from '../../lib/folder-upload-plan'

export function PlanDetails({ plan }: { plan: FolderUploadPlan }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const rows = plan.files
  if (rows.length === 0) return null

  return (
    <details data-testid="folder-upload-details">
      <summary className="text-muted-foreground cursor-pointer select-none py-1 text-sm underline-offset-4 hover:underline pointer-coarse:py-3">
        {t('folderUpload.showAll', { count: rows.length, shown: rows.length.toLocaleString(locale) })}
      </summary>
      <ul className="mt-2 space-y-0.5">
        {rows.map((file, index) => (
          <li key={`${index}:${file.originPath}`} className="flex min-w-0 items-center gap-2 text-xs">
            <ActionTag file={file} />
            <MiddleTruncate text={file.originPath} tail={24} className="min-w-0 flex-1 font-mono text-muted-foreground" />
            {/* The document this row is about to touch, when the project
                calls it something else — a rename here is invisible to the
                drop, and approving a replacement you cannot locate is not
                approval. */}
            {file.existingName && (
              <span
                className="max-w-[45%] shrink-0 truncate text-muted-foreground"
                title={t('folderUpload.alreadyHereAs', { name: file.existingName })}
              >
                {t('folderUpload.alreadyHereAs', { name: file.existingName })}
              </span>
            )}
            {file.existingArchived && <span className="shrink-0 text-muted-foreground">{t('folderUpload.archivedMatch')}</span>}
          </li>
        ))}
      </ul>
    </details>
  )
}

function ActionTag({ file }: { file: PlannedFile }): JSX.Element {
  const t = useTranslations(filesCopy)
  const effective = effectiveAction(file)
  return (
    <CountPill
      tone={effective === 'new' || effective === 'revision' || effective === 'keepBoth' ? 'attention' : 'muted'}
      className="min-w-[5.5rem]"
      data-testid={`folder-upload-action-${effective}`}
    >
      {t(`folderUpload.action.${effective}`)}
    </CountPill>
  )
}
