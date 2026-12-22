'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/format'
import type { AnnotationView } from '@/lib/annotations/types'
import { MarkBody, MarkPlace } from '@/features/documents'

const PLACE_MAX_HEIGHT = 440

export function InboxMarkPlace({ mark, documentName, href }: { mark: AnnotationView; documentName: string; href: string }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const sheet = t('inbox.page.sheet', { page: mark.page })
  if (!mark.onCurrentRevision) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="inbox-mark-elsewhere">
        {mark.revisionNumber === null ? t('inbox.page.earlierRevision') : t('inbox.page.onRevision', { revision: mark.revisionNumber })}
      </p>
    )
  }
  return (
    <Link
      href={href}
      className="group/place border-base bg-card block overflow-hidden border-b focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
      aria-label={t('inbox.page.openPlace', { sheet, number: mark.number })}
      data-testid="inbox-mark-place"
    >
      <MarkPlace mark={mark} documentName={documentName} label={sheet} maxHeight={PLACE_MAX_HEIGHT} className="bg-sheet *:rounded-none *:border-0 *:shadow-none *:ring-0" />
      <span className="text-muted-foreground flex items-center justify-between gap-3 border-t border-base px-5 py-2.5 text-sm md:px-10">
        <span className="min-w-0 truncate">{[documentName, sheet].filter(Boolean).join(', ')}</span>
        <ArrowUpRight aria-hidden className="size-3.5 shrink-0 group-hover/place:text-foreground" />
      </span>
    </Link>
  )
}

export function InboxMarkThread({ mark, viewerId }: { mark: AnnotationView; viewerId: string | null }): JSX.Element | null {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  if (mark.replies.length === 0) return null
  return (
    <ol className="flex flex-col gap-3" aria-label={t('inbox.page.thread')} data-testid="inbox-mark-thread">
      {mark.replies.map((reply) => (
        <li key={reply.id} className="flex flex-col gap-0.5" data-testid="inbox-mark-reply-entry">
          <p className="text-muted-foreground text-xs">
            <span className="text-foreground font-medium">
              {reply.authorKind === 'person' ? (reply.createdByName ?? t('inbox.unknownActor')) : t('mentions.picker.agentName')}
            </span>
            {', '}
            <time dateTime={reply.createdAt} title={formatAbsoluteTime(reply.createdAt, locale)}>
              {formatRelativeTime(reply.createdAt, locale)}
            </time>
          </p>
          <p className="text-foreground whitespace-pre-line text-sm leading-relaxed">
            <MarkBody text={reply.body} mentions={reply.mentions} viewerId={viewerId} />
          </p>
        </li>
      ))}
    </ol>
  )
}
