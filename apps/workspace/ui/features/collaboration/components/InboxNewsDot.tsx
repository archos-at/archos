'use client'

import type { JSX } from 'react'
import { AttentionDot } from '@/components/ui/attention-dot'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'

export function InboxNewsDot({ unread, className }: { unread: number; className?: string }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  return <AttentionDot show={unread > 0} label={t('inbox.bell.news', { count: unread })} className={className} />
}
