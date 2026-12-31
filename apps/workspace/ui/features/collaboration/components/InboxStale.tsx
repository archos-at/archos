'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { STALE_AFTER_DAYS } from '@/lib/inbox/inbox-stale'
import type { InboxItemView } from '@/lib/inbox/types'
import { dismissProposal } from '@/lib/proposals/client'
import { inPool } from '@/lib/utils/in-pool'
import type { InboxMatter } from '../lib/inbox-matters'
import { InboxAskedRow } from './InboxAskedRow'

const DISMISSED_AT_ONCE = 4

export interface InboxStaleProps {
  matters: readonly InboxMatter[]
  open: boolean
  onOpenChange: (open: boolean) => void
  openId: string | null
  onPick: (item: InboxItemView) => void
  onDismissed: (items: readonly InboxItemView[]) => void
  dismiss?: (proposalId: string) => Promise<unknown>
}

/** Proposals nobody took up: folded away, still readable one by one, and gone with one no. */
export function InboxStale({ matters, open, onOpenChange, openId, onPick, onDismissed, dismiss = dismissProposal }: InboxStaleProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const [asking, setAsking] = useState(false)
  const dismissAll = async (): Promise<void> => {
    const items = matters.flatMap((matter) => matter.requests)
    const gone = await inPool(items, DISMISSED_AT_ONCE, (item) => dismiss(item.anchorId ?? '').then(() => true, () => false))
    const settled = items.filter((_, index) => gone[index])
    if (settled.length > 0) onDismissed(settled)
    if (settled.length < items.length) toast.error(t('inbox.stale.someFailed', { count: items.length - settled.length }))
    else toast(t('inbox.stale.done', { count: settled.length }))
  }
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="arrives border-base border-t pt-5" data-testid="inbox-stale">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="min-w-0">
          <CollapsibleTrigger className="group/stale rounded-control focus-visible:ring-ring/50 flex min-h-11 items-center gap-2 text-lg font-medium focus-visible:ring-2" data-attr="inbox-stale-toggle">
            {t('inbox.stale.title')}
            <span className="text-muted-foreground text-base font-normal tabular-nums">{matters.length}</span>
            <ChevronDown aria-hidden className="text-muted-foreground size-4 transition-transform group-data-[state=open]/stale:rotate-180 motion-reduce:transition-none" />
          </CollapsibleTrigger>
        </h2>
        {open && (
          <Button variant="ghost" size="sm" className="text-muted-foreground -me-2.5" onClick={() => setAsking(true)} data-testid="inbox-stale-dismiss" data-attr="inbox-stale-dismiss">
            {t('inbox.stale.dismissAll')}
          </Button>
        )}
      </div>
      <CollapsibleContent>
        <p className="text-muted-foreground pb-2 text-sm text-pretty">{t('inbox.stale.hint', { days: STALE_AFTER_DAYS })}</p>
        <ul className="-mx-3 flex flex-col">
          {matters.map((matter) => (
            <li key={matter.key}>
              <InboxAskedRow matter={matter} openId={openId} onPick={onPick} />
            </li>
          ))}
        </ul>
      </CollapsibleContent>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('inbox.stale.confirmTitle', { count: matters.length })}
        description={t('inbox.stale.confirmBody')}
        confirmLabel={t('inbox.stale.dismissAll')}
        cancelLabel={t('inbox.stale.cancel')}
        tone="default"
        onConfirm={dismissAll}
        confirmTestId="inbox-stale-confirm"
      />
    </Collapsible>
  )
}
