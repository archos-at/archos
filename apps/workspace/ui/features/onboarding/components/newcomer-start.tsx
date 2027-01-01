'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import type { NewcomerStart as Start } from '@/lib/onboarding/newcomer-start'
import { cn } from '@/lib/utils'

/** The projects a person was added to, one press away on their first day. */
export function NewcomerStart({ projects, drawings = [] }: Start & { drawings?: readonly ReactNode[] }): JSX.Element {
  const t = useTranslations(onboardingCopy, 'newcomer')
  return (
    <section aria-labelledby="newcomer-start" className="mx-auto mt-1 w-full max-w-2xl" data-testid="newcomer-start">
      <h2 id="newcomer-start" className="text-[15px] font-medium">
        {t('title')}
      </h2>
      <ul className={cn('mt-3 grid gap-2', projects.length > 1 && 'md:grid-cols-2')}>
        {projects.map(({ id, name }, index) => (
          <li key={id}>
            <Link
              href={`/app/projects/${encodeURIComponent(id)}/chat`}
              className={cn(
                'bg-card hover:bg-sheet-hover rounded-surface duration-snap flex min-h-16 items-center gap-3 py-2 pl-3 pr-4 text-sm font-medium shadow-xs transition-colors ease-out motion-reduce:transition-none',
                FOCUS_RING
              )}
              data-attr="newcomer-project-open"
            >
              {drawings[index] && <span className="w-16 shrink-0">{drawings[index]}</span>}
              <span className="min-w-0 flex-1 truncate" title={name}>
                {name}
              </span>
              <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
