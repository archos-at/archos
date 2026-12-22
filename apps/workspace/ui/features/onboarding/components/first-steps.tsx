'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { Plus, UserPlus } from 'lucide-react'
import { NEW_PROJECT_PATH } from '@/components/shell/landing'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import type { FirstSteps as FirstStepsView } from '@/lib/onboarding/first-steps'

const STEPS = ['project', 'documents', 'question'] as const

export function FirstSteps({ canCreate, canInvite, addedBy }: FirstStepsView): JSX.Element {
  const t = useTranslations(onboardingCopy, 'firstSteps')
  const { locale } = useLocale()
  if (addedBy || !canCreate) {
    const names = new Intl.ListFormat(locale, { type: 'disjunction' }).format(addedBy ?? [])
    return (
      <section className="mx-auto w-full max-w-xl text-center" aria-labelledby="first-steps" data-testid="first-steps">
        <h2 id="first-steps" className="text-sm font-medium">{t('waiting.title')}</h2>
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
      className="bg-card mx-auto mt-1 flex w-full max-w-xl flex-col gap-4 rounded-surface p-5 shadow-xs"
      aria-labelledby="first-steps"
      data-testid="first-steps"
    >
      <h2 id="first-steps" className="text-[15px] font-medium">{t('title')}</h2>
      <ol className="flex flex-col gap-2.5">
        {STEPS.map((step, index) => (
          <li key={step} className="flex gap-3 text-[13px]">
            <span aria-hidden className="text-muted-foreground w-4 shrink-0 tabular-nums">{index + 1}.</span>
            <p className="min-w-0">
              <span className="text-foreground font-medium">{t(`steps.${step}.title`)}</span>{' '}
              <span className="text-muted-foreground">{t(`steps.${step}.body`)}</span>
            </p>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button asChild data-attr="first-steps-project-create">
          <Link href={NEW_PROJECT_PATH}>
            <Plus className="size-4" aria-hidden />
            {t('create')}
          </Link>
        </Button>
        {canInvite && (
          <Button asChild variant="secondary" data-attr="first-steps-colleague-invite">
            <Link href="/app/organization/access">
              <UserPlus className="size-4" aria-hidden />
              {t('invite')}
            </Link>
          </Button>
        )}
      </div>
    </section>
  )
}
