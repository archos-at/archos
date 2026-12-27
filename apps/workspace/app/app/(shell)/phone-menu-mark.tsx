'use client'

import type { JSX } from 'react'

import { callingRows } from '@/components/shell/rail-chat-order'
import { useRailChats } from '@/components/shell/rail-chats'
import { AttentionDot } from '@/components/ui/attention-dot'
import { useInboxBadge } from '@/features/collaboration/hooks/use-inbox'
import { useFeedbackUpdatedCount } from '@/features/product-feedback/components'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { cn } from '@/lib/utils'

export function PhoneMenuMark({ canAccessInbox }: { canAccessInbox: boolean }): JSX.Element | null {
  const t = useTranslations(navCopy)
  const isMobile = useIsMobile()
  const { pending, unread } = useInboxBadge(canAccessInbox && isMobile)
  const feedbackNews = useFeedbackUpdatedCount() > 0
  const chats = useRailChats()
  const calling = callingRows(chats?.items ?? []).length + (chats?.callingOnOtherSide ?? 0)
  return (
    <AttentionDot
      show={calling > 0 || pending + unread > 0 || feedbackNews}
      label={calling > 0 ? t('chatsWaiting', { count: calling }) : t('phoneMenu.news')}
      className={cn('absolute right-2 top-2', calling > 0 && 'bg-your-turn')}
    />
  )
}
