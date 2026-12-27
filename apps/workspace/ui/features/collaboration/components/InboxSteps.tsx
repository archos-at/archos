import type { JSX } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxItemView } from '@/lib/inbox/types'

export function InboxSteps({ items, open, onPick }: { items: readonly InboxItemView[]; open: InboxItemView; onPick: (item: InboxItemView) => void }): JSX.Element | null {
  const t = useTranslations(collaborationCopy)
  const at = items.findIndex((item) => item.id === open.id)
  if (at < 0 || items.length < 2) return null
  const step = (by: number): InboxItemView | undefined => items[at + by]
  return (
    <span className="flex items-center" data-testid="inbox-steps">
      <Button variant="ghost" size="icon" className="size-8" disabled={!step(-1)} onClick={() => onPick(step(-1) as InboxItemView)} aria-label={t('inbox.steps.previous')} data-testid="inbox-steps-previous" data-attr="inbox-steps-previous">
        <ChevronLeft aria-hidden />
      </Button>
      <span className="text-muted-foreground text-sm tabular-nums">{t('inbox.steps.position', { at: at + 1, of: items.length })}</span>
      <Button variant="ghost" size="icon" className="size-8" disabled={!step(1)} onClick={() => onPick(step(1) as InboxItemView)} aria-label={t('inbox.steps.next')} data-testid="inbox-steps-next" data-attr="inbox-steps-next">
        <ChevronRight aria-hidden />
      </Button>
    </span>
  )
}
