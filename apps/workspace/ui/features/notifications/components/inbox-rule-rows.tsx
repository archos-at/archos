'use client'

import type { JSX } from 'react'
import { BellRing } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { notificationsCopy } from '@/i18n/namespaces/notifications'
import { INBOX_RULES, inboxRuleOf, inboxRulePatch, isMutable, PUSH_CATEGORIES, type InboxRule, type PushCategory } from '@/lib/inbox/push-categories'
import { cn } from '@/lib/utils'
import type { UsePushNotificationsResult } from '../hooks/use-push-notifications'

export type InboxRulesSource = Pick<UsePushNotificationsResult, 'phase' | 'preferences' | 'preferencesKnown' | 'error' | 'updatePreferences'>

export function InboxRuleRows({ push, pointedAt = null }: { push: InboxRulesSource; pointedAt?: string | null }): JSX.Element {
  const t = useTranslations(notificationsCopy)
  if (push.phase === 'loading') {
    return (
      <div className="flex flex-col" aria-busy="true">
        {PUSH_CATEGORIES.map((category) => (
          <RuleRow key={category} category={category} push={push} pointedAt={pointedAt === category} reading />
        ))}
      </div>
    )
  }
  if (!push.preferencesKnown) return <LoadError title={t('rules.loadFailed')} />
  return (
    <div className="arrives flex flex-col">
      {PUSH_CATEGORIES.map((category) => (
        <RuleRow key={category} category={category} push={push} pointedAt={pointedAt === category} />
      ))}
      <Arrival>
        {push.error === 'preferences' && (
          <p role="alert" className="text-error pt-2 text-sm">
            {t('preferencesFailed')}
          </p>
        )}
      </Arrival>
    </div>
  )
}

/** A kind that always arrives offers no way to keep it out, and where the server sends no pushes no rule promises one. */
function offered(category: PushCategory, pushes: boolean): InboxRule[] {
  return INBOX_RULES.filter((rule) => (rule === 'off' ? isMutable(category) : rule === 'push' ? pushes : true))
}

function RuleRow({ category, push, pointedAt, reading = false }: { category: PushCategory; push: InboxRulesSource; pointedAt: boolean; reading?: boolean }): JSX.Element {
  const t = useTranslations(notificationsCopy)
  const pushes = push.phase !== 'off'
  const rules = offered(category, pushes)
  const rule = inboxRuleOf(push.preferences, category)
  const shown = !pushes && rule === 'push' ? 'inbox' : rule
  const label = t(`categories.${category}.label`)
  const control =
    rules.length > 1 ? (
      <ToggleGroup
        type="single"
        segmented
        size="sm"
        className="shrink-0"
        value={shown}
        onValueChange={(next) => next && void push.updatePreferences(inboxRulePatch(category, next as InboxRule))}
        aria-label={label}
      >
        {rules.map((option) => (
          <ToggleGroupItem key={option} value={option} data-testid={`inbox-rule-${category}-${option}`} data-attr={`inbox-rule-${option}`}>
            {option === 'push' && <BellRing aria-hidden />}
            {t(`rules.${option}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    ) : (
      <p className="text-muted-foreground shrink-0 text-xs">{t('rules.always')}</p>
    )
  return (
    <div className={cn('border-base -mx-3 flex items-center justify-between gap-x-6 gap-y-2 rounded-control px-3 py-3 max-sm:flex-col max-sm:items-start', pointedAt && 'bg-selected')} data-testid={reading ? 'inbox-rule-skeleton' : `inbox-rule-${category}`} data-rule={reading ? undefined : shown}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-foreground text-sm font-medium">{label}</p>
        <p className="text-muted-foreground text-pretty text-xs leading-5">{t(`categories.${category}.hint`)}</p>
      </div>
      {reading ? (
        <Skeleton className="shrink-0">
          <div className="invisible">{control}</div>
        </Skeleton>
      ) : (
        control
      )}
    </div>
  )
}
