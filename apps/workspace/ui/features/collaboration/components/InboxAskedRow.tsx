'use client'

import type { JSX } from 'react'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { formatRelativeTime } from '@/lib/format'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import type { InboxItemView } from '@/lib/inbox/types'
import { cn } from '@/lib/utils'
import { inboxDue, type InboxDue } from '../lib/inbox-due'
import { leadOf } from '../lib/inbox-lead'
import type { InboxMatter } from '../lib/inbox-matters'
import { InboxRow } from './InboxRow'

/** The document first: the project is what gives way where the line is short, and is not said twice while the line has more. */
function where(item: InboxItemView, personal: string, shown: string): string | null {
  const named = item.subject !== null && item.subject !== item.projectName && !shown.includes(item.subject)
  if (!named) return item.projectName && shown.includes(item.projectName) ? null : (item.projectName ?? personal)
  return item.projectName && !shown.includes(item.projectName) ? `${item.subject}, ${item.projectName}` : item.subject
}

export interface InboxAskedRowProps {
  matter: InboxMatter
  /** Who asks, where no heading above the line says so. */
  who?: string | null
  openId: string | null
  onPick: (item: InboxItemView) => void
}

const DUE_TONE: Readonly<Record<InboxDue['urgency'], string>> = { overdue: 'text-error', soon: 'text-warning', date: '' }

export function InboxAskedRow({ matter, who = null, openId, onPick }: InboxAskedRowProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const face = matter.requests[0]
  const { title, short, act } = inboxItemCopy(face, t, namespaceRoot(collaborationCopy, locale), locale)
  const said = leadOf(face, title)
  const asks = said.lead === title && short !== undefined
  const lead = asks ? short : said.lead
  const { detail } = said
  const about = !face.proposal && !asks && lead === title && detail && !lead.includes(detail) ? detail : null
  const more = matter.requests.length - 1
  const due = inboxDue(face, t, locale)
  const current = [...matter.requests, ...matter.news].some((item) => item.id === openId)
  const under = [
    who,
    said.lead !== title && !said.lead.includes('?') && act,
    more > 0 && face.proposal && t('inbox.ask.times', { count: more + 1 }),
    about,
    where(face, t('inbox.page.personal'), lead),
    more > 0 && !face.proposal && t('inbox.entryMore', { count: more }),
  ]
  return (
    <InboxRow
      testId="inbox-entry"
      itemId={face.id}
      current={current}
      unread
      title={lead}
      under={
        <>
          {due && <span className={cn(due.urgency !== 'date' && 'font-medium', !current && DUE_TONE[due.urgency])}>{due.label}, </span>}
          {under.filter(Boolean).join(', ')}
        </>
      }
      aside={formatRelativeTime(face.createdAt, locale, undefined, 'short')}
      onPick={() => onPick(face)}
    />
  )
}
