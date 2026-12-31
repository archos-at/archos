'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import type { NewcomerStart as Start } from '@/lib/onboarding/newcomer-start'
import { cn } from '@/lib/utils'

/** The projects a person was added to, one press away on their first day. */
export function NewcomerStart({ projects }: Start): JSX.Element {
  const t = useTranslations(onboardingCopy, 'newcomer')
  return (
    <section aria-labelledby="newcomer-start" className="mx-auto w-full max-w-md" data-testid="newcomer-start">
      <h2 id="newcomer-start" className="text-muted-foreground px-2 text-xs">
        {t('title')}
      </h2>
      <ul className="mt-1">
        {projects.map(({ id, name }) => (
          <li key={id}>
            <Link href={`/app/projects/${encodeURIComponent(id)}/chat`} className={cn('hover:bg-hover rounded-control duration-snap flex min-h-9 items-center gap-2 px-2 text-sm transition-colors ease-out motion-reduce:transition-none pointer-coarse:min-h-11', FOCUS_RING)} data-attr="newcomer-project-open">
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
