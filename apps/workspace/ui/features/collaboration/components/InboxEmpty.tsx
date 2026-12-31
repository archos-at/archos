import type { JSX } from 'react'
import { AlarmClock, Check, type LucideIcon } from 'lucide-react'
import { EmptyState } from '@/components/ui/empty-state'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxShelf } from '../lib/inbox-tabs'

const ICON: Record<InboxShelf, LucideIcon> = { later: AlarmClock, done: Check }

/** An empty shelf says what belongs on it, so it explains itself before anything is there. */
export function InboxEmpty({ shelf }: { shelf: InboxShelf }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  return <EmptyState icon={ICON[shelf]} title={t(`inbox.empty.${shelf}Title`)} description={t(`inbox.empty.${shelf}Description`)} className="arrives border-0 bg-transparent" />
}
