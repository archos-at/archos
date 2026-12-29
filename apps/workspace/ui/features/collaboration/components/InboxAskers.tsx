'use client'

import type { JSX } from 'react'
import { PresentRows } from '@/components/motion/presence-list'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatRelativeTime } from '@/lib/format'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import type { InboxItemView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import type { InboxAsker } from '../lib/inbox-askers'
import { inboxDue } from '../lib/inbox-due'
import { leadOf } from '../lib/inbox-lead'
import type { InboxMatter } from '../lib/inbox-matters'
import { InboxRow } from './InboxRow'

export interface InboxAskersProps {
  askers: readonly InboxAsker[]
  viewerId: string | null
  openId: string | null
  onPick: (item: InboxItemView) => void
}

export function InboxAskers({ askers, viewerId, openId, onPick }: InboxAskersProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  return (
    <ul className="flex flex-col gap-6" data-testid="inbox-askers">
      <PresentRows>
        {askers.map((asker) => {
          const name = asker.userId === null ? t('mentions.picker.agentName') : asker.userId === viewerId ? t('inbox.askers.yourself') : (asker.name ?? t('inbox.unknownActor'))
          return (
            <li key={asker.key} className="flex flex-col gap-1" data-testid="inbox-asker">
              <div className="flex min-h-8 items-center gap-3">
                {asker.userId === null ? <AgentGlyph size="lg" tone="outline" /> : <PersonAvatar person={{ userId: asker.userId, name }} />}
                <h2 className="min-w-0 flex-1 truncate font-medium">{name}</h2>
                <time dateTime={asker.since} className={cn('shrink-0 text-sm tabular-nums', asker.late ? 'text-error' : 'text-muted-foreground')}>
                  {formatRelativeTime(asker.since, locale)}
                </time>
              </div>
              <ul className="-me-3 flex flex-col ps-8">
                <PresentRows>
                  {asker.matters.map((matter) => (
                    <li key={matter.key}>
                      <AskedRow matter={matter} openId={openId} onPick={onPick} />
                    </li>
                  ))}
                </PresentRows>
              </ul>
            </li>
          )
        })}
      </PresentRows>
    </ul>
  )
}

/** The document first: the project is what gives way where the line is short. */
function where(item: InboxItemView, personal: string, shown: string): string {
  const named = item.subject !== null && item.subject !== item.projectName && !shown.includes(item.subject)
  return [named && item.subject, item.projectName ?? (named ? null : personal)].filter(Boolean).join(', ')
}

function AskedRow({ matter, openId, onPick }: { matter: InboxMatter; openId: string | null; onPick: (item: InboxItemView) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const face = matter.requests[0]
  const { title } = inboxItemCopy(face, t, namespaceRoot(collaborationCopy, locale), locale)
  const { lead } = leadOf(face, title)
  const more = matter.requests.length - 1
  const due = inboxDue(face, t, locale)
  const current = [...matter.requests, ...matter.news].some((item) => item.id === openId)
  return (
    <InboxRow
      testId="inbox-entry"
      itemId={face.id}
      current={current}
      unread={matter.requests.some((item) => !item.read)}
      title={lead}
      under={
        <>
          {due && <span className={cn(due.urgency === 'overdue' && !current && 'text-error')}>{due.label}, </span>}
          {where(face, t('inbox.page.personal'), lead)}
          {more > 0 && `, ${t('inbox.entryMore', { count: more })}`}
        </>
      }
      onPick={() => onPick(face)}
    />
  )
}
