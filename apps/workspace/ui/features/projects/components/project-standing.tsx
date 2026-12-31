'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { documentFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { ME } from '@/lib/auth/me'
import type { NewDocument, ProjectStanding as Standing } from '@/lib/projects/project-standing-types'

export function ProjectStanding({ standing }: { standing: Standing }): JSX.Element | null {
  const t = useTranslations(chatCopy)
  const { projectId, newDocuments, moreNew, yourPoints, yourOverduePoints } = standing
  if (newDocuments.length === 0 && yourPoints === 0) return null
  const openPoints = `/app/projects/${encodeURIComponent(projectId)}/open-points?assignee=${ME}`

  return (
    <nav aria-label={t('standing.label')} className="flex flex-wrap justify-center gap-2" data-testid="project-standing">
      {newDocuments.length > 0 && <NewDocuments projectId={projectId} documents={newDocuments} more={moreNew} />}
      {yourPoints > 0 && (
        <Button asChild variant="secondary" size="sm" data-attr="project-start-points-open">
          <Link href={openPoints} data-testid="standing-points">
            {t(yourOverduePoints > 0 ? 'standing.pointsOverdue' : 'standing.points', { count: yourPoints, overdue: yourOverduePoints })}
          </Link>
        </Button>
      )}
    </nav>
  )
}

function NewDocuments({
  projectId,
  documents,
  more,
}: {
  projectId: string
  documents: readonly NewDocument[]
  more: boolean
}): JSX.Element {
  const t = useTranslations(chatCopy)
  const [only] = documents
  if (documents.length === 1 && only && !more) {
    return (
      <Button asChild variant="secondary" size="sm" data-attr="project-start-documents-open">
        <Link href={documentFilesHref(projectId, only.id)} title={only.name} data-testid="standing-documents">
          {t('standing.oneDocument')}
        </Link>
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="sm" data-testid="standing-documents" data-attr="project-start-documents-open">
          {t('standing.documents', { count: more ? `${documents.length}+` : documents.length })}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-80">
        {documents.map((document) => (
          <DropdownMenuItem key={document.id} asChild>
            <Link href={documentFilesHref(projectId, document.id)} title={document.name}>
              <span className="truncate">{document.name}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
