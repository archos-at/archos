'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { TimeAgo } from '@/components/ui/time-ago'
import { documentFilesHref, reviewFilesHref } from '@/features/documents'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { CLAUSE_JOIN, formatDate } from '@/lib/format'
import { projectIssueHref } from '@/lib/project-issues/wire'
import { cn } from '@/lib/utils'
import {
  PROJECT_STANDING_ROWS,
  type ProjectStanding as Standing,
  type StandingPoint,
} from '@/lib/projects/project-standing-types'

const COLUMNS = 'grid w-full grid-cols-1 gap-x-10 gap-y-5 @2xl/chat:grid-cols-2'
const ROW =
  'hover:bg-hover focus-visible:ring-ring/60 -mx-2 flex h-11 min-w-0 flex-col justify-center rounded-control px-2 transition-colors duration-quick ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2'

function Column({
  title,
  href,
  all,
  children,
}: {
  title: string
  href: string
  all: string
  children: ReactNode
}): JSX.Element {
  return (
    <section className="min-w-0" aria-label={title}>
      <div className="flex h-8 items-center justify-between gap-3">
        <h2 className="text-foreground text-[13px] font-medium">{title}</h2>
        <Link
          href={href}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/60 -mr-2 inline-flex min-h-8 items-center gap-1 rounded-control px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 pointer-coarse:min-h-11"
        >
          {all}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>
      {children}
    </section>
  )
}

export function ProjectStanding({ standing }: { standing: Standing }): JSX.Element {
  const t = useTranslations(chatCopy)
  const { locale } = useLocale()
  const { projectId, documents, points } = standing
  const files = `/app/projects/${encodeURIComponent(projectId)}/files`

  const pointFacts = (point: StandingPoint): ReactNode => (
    <>
      {point.assignee && <>{point.assignee === 'you' ? t('standing.forYou') : point.assignee.name}{CLAUSE_JOIN}</>}
      {point.dueOn && (
        <>
          <span className={cn(point.overdue && 'text-destructive')}>
            {t(point.overdue ? 'standing.overdueSince' : 'standing.dueOn', { date: formatDate(point.dueOn, locale) })}
          </span>
          {CLAUSE_JOIN}
        </>
      )}
      {point.document?.name ?? t('standing.fromChat')}
    </>
  )

  return (
    <div className={COLUMNS} data-testid="project-standing">
      <Column title={t('standing.documents')} href={files} all={t('standing.allDocuments')}>
        {documents.length === 0 ? (
          <p className="text-muted-foreground py-2 text-[13px]">{t('standing.noDocuments')}</p>
        ) : (
          <ul>
            {documents.map((document) => (
              <li key={document.id}>
                <Link href={documentFilesHref(projectId, document.id)} className={ROW} data-testid="standing-document">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="text-foreground min-w-0 truncate text-[13px]" title={document.name}>{document.name}</span>
                    {document.isNew && <Badge variant="secondary" className="shrink-0">{t('standing.new')}</Badge>}
                  </span>
                  <TimeAgo date={document.createdAt} locale={locale} className="text-muted-foreground text-xs" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Column>
      <Column title={t('standing.points')} href={`${files}/open-points`} all={t('standing.allPoints')}>
        {points.length === 0 ? (
          <p className="text-muted-foreground py-2 text-[13px]">{t('standing.noPoints')}</p>
        ) : (
          <ul>
            {points.map((point) => (
              <li key={point.id}>
                <Link
                  href={point.document ? reviewFilesHref(projectId, { documentId: point.document.id, annotationId: point.id }) : projectIssueHref(projectId, point.id)}
                  className={ROW}
                  data-testid="standing-point"
                >
                  <span className="text-foreground truncate text-[13px]" title={point.text}>{point.text}</span>
                  <span className="text-muted-foreground truncate text-xs">{pointFacts(point)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Column>
    </div>
  )
}

export function ProjectStandingSkeleton(): JSX.Element {
  return (
    <div className={COLUMNS} aria-hidden data-testid="project-standing-skeleton">
      {[0, 1].map((column) => (
        <div key={column}>
          <div className="flex h-8 items-center"><Skeleton className="h-3 w-28" /></div>
          {Array.from({ length: PROJECT_STANDING_ROWS }, (_, row) => (
            <div key={row} className="flex h-11 flex-col justify-center gap-1.5">
              <Skeleton className="h-3 w-3/5" />
              <Skeleton className="h-2.5 w-24" />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
