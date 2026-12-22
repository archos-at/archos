'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { FileText, ListChecks } from 'lucide-react'
import { LauncherButton, LauncherLink } from '@/components/ui/launcher'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { documentFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { ASSIGNEE_ME } from '@/lib/annotations/project-types'
import type { ProjectStanding as Standing } from '@/lib/projects/project-standing-types'

const ROW =
  'hover:bg-hover focus-visible:ring-ring/60 flex min-h-9 min-w-0 items-center rounded-surface px-2.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 pointer-coarse:min-h-11'

function NewDocuments({ projectId, documents }: { projectId: string; documents: Standing['newDocuments'] }): JSX.Element {
  const t = useTranslations(chatCopy)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <LauncherButton icon={FileText} data-attr="chat-launcher-documents">
          {t('standing.newDocuments', { count: documents.total })}
        </LauncherButton>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80 max-w-[calc(100vw-2rem)] p-1.5" aria-label={t('standing.newDocuments', { count: documents.total })}>
        <ul>
          {documents.newest.map((document) => (
            <li key={document.id}>
              <Link href={documentFilesHref(projectId, document.id)} className={ROW} title={document.name}>
                <span className="truncate">{document.name}</span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href={`/app/projects/${encodeURIComponent(projectId)}/files`} className={`${ROW} text-muted-foreground`}>
          {t('standing.allDocuments')}
        </Link>
      </PopoverContent>
    </Popover>
  )
}

export function ProjectStanding({ standing: { projectId, newDocuments, openPoints } }: { standing: Standing }): JSX.Element {
  const t = useTranslations(chatCopy)
  return (
    <>
      {newDocuments.total > 0 && <NewDocuments projectId={projectId} documents={newDocuments} />}
      {openPoints > 0 && (
        <LauncherLink
          href={`/app/projects/${encodeURIComponent(projectId)}/files/open-points?assignee=${ASSIGNEE_ME}`}
          icon={ListChecks}
          data-attr="chat-launcher-points"
        >
          {t('standing.openPoints', { count: openPoints })}
        </LauncherLink>
      )}
    </>
  )
}
