import type { FC } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { FileNotRead } from '@/lib/conversations/files-not-read'

export const FilesNotReadSection: FC<{ files?: FileNotRead[] }> = ({ files }) => {
  const t = useTranslations(chatCopy)
  if (!files?.length) return null
  const label = t('answerDetails.filesNotRead.label')
  return (
    <div className="flex flex-col gap-1" data-testid="files-not-read">
      <SectionLabel>{label}</SectionLabel>
      <ul className="flex flex-col gap-0.5 text-xs leading-relaxed" aria-label={label}>
        {files.map((file) => (
          <li key={`${file.fileName}:${file.reason}`} className="break-words">
            {file.fileName}
            <span className="text-muted-foreground">
              {' · '}
              {t(`answerDetails.filesNotRead.reason.${file.reason}`, { count: file.pages ?? 0 })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
