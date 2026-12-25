'use client'

import type { JSX } from 'react'
import { MessageCircle } from 'lucide-react'

import { SidebarMenu } from '@/components/ui/sidebar'
import { YourTurnDot } from '@/components/ui/chat-state-mark'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { callingRows } from './rail-chat-order'
import type { RailChats } from './rail-chats'
import { RailNavItem } from './rail-nav-item'

/** The folded rail has no room for the chats, only for this: one of them needs the person, and a press opens it. */
export function RailChatsStrip({ chats, pillId }: { chats: RailChats; pillId: string }): JSX.Element | null {
  const t = useTranslations(navCopy)
  const calling = callingRows(chats.items)
  const first = calling[0]
  if (!first) return null
  return (
    <nav aria-label={t('recentChats')} data-rail-strip="" className="mt-4 shrink-0" data-testid="rail-chats-strip">
      <SidebarMenu>
        <RailNavItem
          icon={MessageCircle}
          href={first.href}
          active={false}
          label={calling.length === 1 ? `${first.title} ${t('chatWaiting')}` : t('chatsWaiting', { count: calling.length })}
          badge={<YourTurnDot className="mr-2 mt-1.5" />}
          tooltip
          pillId={pillId}
          tourAnchor="chats-waiting"
          onNavigate={() => chats.onOpen?.(first.id)}
        />
      </SidebarMenu>
    </nav>
  )
}
