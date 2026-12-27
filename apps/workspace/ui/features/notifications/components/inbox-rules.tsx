'use client'

import type { JSX } from 'react'
import { useCallback } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { notificationsCopy } from '@/i18n/namespaces/notifications'
import { INBOX_PLACES } from '@/lib/inbox/inbox-state'
import { INBOX_RULES_PARAM } from '@/shared/navigation/inbox-rules-link'
import { usePushNotifications, type UsePushNotificationsResult } from '../hooks/use-push-notifications'
import { InboxRuleRows } from './inbox-rule-rows'

/** The address says whether it is open and on which kind, so an entry can point at the rule that let it in. */
export function InboxRules(): JSX.Element {
  const t = useTranslations(notificationsCopy)
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const params = useSearchParams()
  const pointedAt = params?.get(INBOX_RULES_PARAM) ?? null
  const show = useCallback(
    (value: string | null): void => {
      const query = new URLSearchParams(params?.toString() ?? '')
      if (value) query.set(INBOX_RULES_PARAM, value)
      else query.delete(INBOX_RULES_PARAM)
      const search = query.toString()
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false })
    },
    [params, pathname, router]
  )
  return (
    <>
      <Button variant="ghost" size="sm" className="text-muted-foreground shrink-0" onClick={() => show('all')} data-testid="inbox-rules-open" data-attr="inbox-rules-open">
        <SlidersHorizontal aria-hidden />
        {t('rules.open')}
      </Button>
      <WhileOpen value={pointedAt}>
        {(pointedAt, open) => (
          <Dialog open={open} onOpenChange={(open) => !open && show(null)}>
            <LoadedRules pointedAt={pointedAt} />
          </Dialog>
        )}
      </WhileOpen>
    </>
  )
}

function LoadedRules({ pointedAt }: { pointedAt: string }): JSX.Element {
  return <InboxRulesView push={usePushNotifications()} pointedAt={pointedAt} />
}

export function InboxRulesView({ push, pointedAt = null }: { push: UsePushNotificationsResult; pointedAt?: string | null }): JSX.Element {
  const t = useTranslations(notificationsCopy)
  return (
    <DialogContent className="gap-6 sm:max-w-2xl" data-testid="inbox-rules">
      <DialogHeader>
        <DialogTitle>{t('rules.title')}</DialogTitle>
        <DialogDescription>{t('rules.description')}</DialogDescription>
      </DialogHeader>
      <InboxRuleRows push={push} pointedAt={pointedAt} />
      {push.phase === 'ready' && push.deviceList === 'ready' && !push.thisDeviceOn && (
        <div className="bg-muted flex flex-wrap items-center justify-between gap-3 rounded-surface px-4 py-3">
          <p className="text-muted-foreground min-w-0 flex-1 text-sm">{t('rules.noDevice')}</p>
          <Button size="sm" variant="secondary" disabled={push.busy} onClick={() => void push.enable()} data-attr="push-enable">
            {t('device.turnOn')}
          </Button>
        </div>
      )}
      <section aria-labelledby="inbox-places-title" className="border-base flex flex-col gap-3 border-t pt-5">
        <h3 id="inbox-places-title" className="text-foreground text-sm font-medium">
          {t('places.title')}
        </h3>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
          {INBOX_PLACES.map((place) => (
            <div key={place} className="contents">
              <dt className="text-foreground">{t(`places.${place}.label`)}</dt>
              <dd className="text-muted-foreground text-pretty max-sm:mb-2">{t(`places.${place}.hint`)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </DialogContent>
  )
}
