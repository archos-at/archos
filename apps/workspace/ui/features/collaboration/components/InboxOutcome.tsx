import type { JSX } from 'react'
import { AlarmClock, Check, CircleDashed } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { placeOfItem } from '@/lib/inbox/inbox-state'
import type { InboxItemView } from '@/lib/inbox/types'
import { formatReturn } from '../lib/inbox-return-time'

/** Where an item that is off the lists stands: when it is back, or whether what it asked for was settled. */
export function InboxOutcome({ item }: { item: InboxItemView }): JSX.Element | null {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const place = placeOfItem(item)
  const said =
    place === 'later' && item.snoozedUntil
      ? { Icon: AlarmClock, text: t('inbox.outcome.back', { when: formatReturn(item.snoozedUntil, locale) }) }
      : place !== 'done' || !item.actionable
        ? null
        : item.state === 'resolved'
          ? { Icon: Check, text: t('inbox.outcome.settled') }
          : item.state === 'inert'
            ? { Icon: Check, text: t('inbox.inert') }
            : { Icon: CircleDashed, text: t('inbox.outcome.stillOpen') }
  if (!said) return null
  return (
    <span className="text-muted-foreground inline-flex shrink-0 items-center gap-1 text-xs tabular-nums [&_svg]:size-3" data-testid="inbox-outcome">
      <said.Icon aria-hidden />
      {said.text}
    </span>
  )
}
