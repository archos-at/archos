'use client'

import type { JSX } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { FileItem } from './project-file-workspace'
import { AssignPopover } from './assign-popover'
import { askAboutFile } from '../lib/ask-about-file'

export function AskColleagueButton({
  projectId,
  file,
  documentId,
}: {
  projectId: string
  file: FileItem
  documentId: string
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const router = useRouter()
  return (
    <AssignPopover
      documentId={documentId}
      assignees={file.assignees ?? []}
      pickOnly
      onPick={(person) => {
        const name = person.name || person.email || t('assignment.to')
        askAboutFile({
          projectId,
          file,
          ask: `@${name} `,
          mentions: [{ targetId: person.userId, display: name }],
          navigate: (href) => router.push(href),
        })
      }}
      onChanged={() => undefined}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="h-8 w-full" data-attr="files-ask-colleague">
          {t('assignment.askColleague')}
        </Button>
      }
    />
  )
}
