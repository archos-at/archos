'use client'

import { useId, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { Plus, UserPlus } from 'lucide-react'
import { NEW_PROJECT_PATH } from '@/components/shell/landing'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import type { FirstSteps as FirstStepsView } from '@/lib/onboarding/first-steps'

const STEPS = ['project', 'documents', 'question'] as const

export interface FirstStepsProps extends FirstStepsView {
  /** What each step is about, drawn: handed in by the page, so only a person who sees them loads the lines. */
  drawings?: Record<(typeof STEPS)[number], ReactNode>
}

export function FirstSteps({ canCreate, canInvite, addedBy, drawings }: FirstStepsProps): JSX.Element {
  const t = useTranslations(onboardingCopy, 'firstSteps')
  const { locale } = useLocale()
  const titleId = useId()
  if (addedBy || !canCreate) {
    const names = new Intl.ListFormat(locale, { type: 'disjunction' }).format(addedBy ?? [])
    return (
      <section className="mx-auto w-full max-w-xl text-center" aria-labelledby={titleId} data-testid="first-steps">
        {drawings && <div className="mx-auto mb-3 w-28">{drawings.project}</div>}
        <h2 id={titleId} className="text-sm font-medium">{t('waiting.title')}</h2>
        {addedBy && (
          <p className="mt-1 text-pretty text-[13px]">{names ? t('waiting.askNamed', { names }) : t('waiting.ask')}</p>
        )}
        <p className="text-muted-foreground mt-1 text-pretty text-[13px]">{t('waiting.body')}</p>
        {canCreate && (
          <Button asChild variant="secondary" size="sm" className="mt-3" data-attr="first-steps-project-create">
            <Link href={NEW_PROJECT_PATH}>
              <Plus className="size-4" aria-hidden />
              {t('waiting.createOwn')}
            </Link>
          </Button>
        )}
      </section>
    )
  }
  return (
    <section
      className="bg-card mx-auto mt-1 flex w-full max-w-4xl flex-wrap items-center justify-between gap-x-4 gap-y-5 rounded-surface p-5 shadow-xs"
      aria-labelledby={titleId}
      data-testid="first-steps"
    >
      <h2 id={titleId} className="text-[15px] font-medium">{t('title')}</h2>
      <div className="flex flex-wrap gap-2 max-md:order-last max-md:w-full max-md:*:w-full">
        {canInvite && (
          <Button asChild variant="secondary" className="max-md:order-last" data-attr="first-steps-colleague-invite">
            <Link href="/app/organization/access">
              <UserPlus className="size-4" aria-hidden />
              {t('invite')}
            </Link>
          </Button>
        )}
        <Button asChild data-attr="first-steps-project-create">
          <Link href={NEW_PROJECT_PATH}>
            <Plus className="size-4" aria-hidden />
            {t('create')}
          </Link>
        </Button>
      </div>
      <ol className="grid w-full gap-4 md:grid-cols-3 md:gap-6">
        {STEPS.map((step, index) => (
          <li key={step} className="flex items-center gap-4 text-[13px] md:items-start">
            {drawings && <div className="w-24 shrink-0">{drawings[step]}</div>}
            <p className="min-w-0 text-pretty">
              <span className="text-foreground block font-medium">
                <span className="text-muted-foreground tabular-nums">{index + 1}</span> {t(`steps.${step}.title`)}
              </span>
              <span className="text-muted-foreground mt-0.5 block">{t(`steps.${step}.body`)}</span>
            </p>
          </li>
        ))}
      </ol>
    </section>
  )
}
