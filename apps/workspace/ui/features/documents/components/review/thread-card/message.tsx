'use client'

import type { JSX } from 'react'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { TimeAgo } from '@/components/ui/time-ago'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AgentWakeTrigger, MarkMention } from '@/lib/annotations/types'
import { isAgentKind, type AgentKind } from '@/lib/agent-kind'
import { useAgentByline } from '../agent-attribution'
import { MarkBody } from '../mark-body'

/** A person's disc in a thread: the author of a message, and each side of who has it now. */
export const THREAD_FACE = 'size-6 text-[10px]'

export function Message({
  authorKind,
  name: ownName,
  userId: ownUserId,
  at: ownAt,
  body,
  mentions,
  viewerId,
  proposal,
  woken,
  editedAt,
  actions,
  attachments,
  imported,
}: {
  authorKind: 'person' | AgentKind
  name: string | null
  userId: string
  at: string
  body: string
  mentions?: readonly MarkMention[]
  viewerId: string | null
  proposal?: boolean
  woken?: { trigger: AgentWakeTrigger; number: number | string } | null
  editedAt?: string | null
  actions?: React.ReactNode
  /** What came with the message, under its text: its photos. */
  attachments?: React.ReactNode
  /** Brought in by a BCF file: shown under the file's author and date, never as the importer's own words. */
  imported?: { author: string | null; date: string | null } | null
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const author = imported ? (imported.author ?? t('review.someone')) : null
  const name = author ? t('review.importedAuthor', { name: author }) : ownName
  const userId = author ? `bcf:${author}` : ownUserId
  const at = imported?.date ?? ownAt
  const avatarName = author ?? name
  const { locale } = useLocale()
  const byline = useAgentByline()
  const wokenTitle = woken
    ? name
      ? t('review.attribution.wokenTitle', { name, number: woken.number })
      : t('review.attribution.wokenTitleNameless', { number: woken.number })
    : undefined
  return (
    <div className="flex gap-2.5">
      {isAgentKind(authorKind) ? (
        <AgentGlyph />
      ) : (
        <PersonAvatar
          size="sm"
          className={THREAD_FACE}
          person={{ userId, name: avatarName ?? t('review.someone'), profilePictureUrl: null }}
        />
      )}
      <div className="min-w-0 flex-1">
        {/* The name gives way, the time never wraps: „2 hours ago" on two lines reads as two facts. */}
        <p className="flex min-w-0 items-baseline gap-1.5 text-xs">
          <span
            className="text-foreground min-w-0 truncate font-medium"
            data-testid={isAgentKind(authorKind) ? 'thread-byline' : undefined}
            title={isAgentKind(authorKind) ? byline(name, { proposal }) : (name ?? undefined)}
          >
            {isAgentKind(authorKind) ? byline(name, { proposal }) : (name ?? t('review.someone'))}
          </span>
          <TimeAgo date={at} locale={locale} className="text-muted-foreground shrink-0 whitespace-nowrap" />
          {editedAt && (
            <span
              className="text-muted-foreground shrink-0 whitespace-nowrap"
              title={new Date(editedAt).toLocaleString(locale)}
              data-testid="thread-edited"
            >
              · {t('review.edited')}
            </span>
          )}
          {actions && <span className="-my-1 ml-auto shrink-0">{actions}</span>}
        </p>
        {woken && (
          <p className="text-muted-foreground text-[11px] leading-4" title={wokenTitle} data-testid="thread-woken">
            {t(`review.attribution.woken.${woken.trigger}`)}
          </p>
        )}
        <p className="text-foreground mt-0.5 text-[13px] leading-5 break-words whitespace-pre-wrap">
          <MarkBody text={body} mentions={mentions} viewerId={viewerId} />
        </p>
        {attachments}
      </div>
    </div>
  )
}
