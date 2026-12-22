import type { JSX } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { notificationsCopy } from '@/i18n/namespaces/notifications'
import { INBOX_SETTLED_BY, placeOfItem } from '@/lib/inbox/inbox-state'
import type { InboxItemType, InboxItemView } from '@/lib/inbox/types'
import { INBOX_RULES_PARAM } from '@/shared/navigation/inbox-rules-link'

/** Which kind an item is, what takes it off the list, and the way to the rule that let it in. */
export function InboxWhy({ item }: { item: InboxItemView }): JSX.Element | null {
  const t = useTranslations(collaborationCopy)
  const tKinds = useTranslations(notificationsCopy)
  const pathname = usePathname() ?? ''
  const params = useSearchParams()
  if (!item.category) return null
  const query = new URLSearchParams(params?.toString() ?? '')
  query.set(INBOX_RULES_PARAM, item.category)
  const settledBy = item.actionable ? INBOX_SETTLED_BY[item.type as InboxItemType] : undefined
  return (
    <p className="text-muted-foreground text-xs leading-5" data-testid="inbox-why">
      <span className="text-foreground font-medium">{tKinds(`categories.${item.category}.label`)}</span>
      {'. '}
      {placeOfItem(item) !== 'done' && `${t(`inbox.why.${settledBy ?? 'news'}`)} `}
      <Link href={`${pathname}?${query.toString()}`} scroll={false} className="text-foreground underline-offset-4 hover:underline" data-testid="inbox-why-rules">
        {t('inbox.why.change')}
      </Link>
    </p>
  )
}
