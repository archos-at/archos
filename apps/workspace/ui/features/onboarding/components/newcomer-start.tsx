'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { onboardingCopy } from '@/i18n/namespaces/onboarding'
import type { NewcomerStart as Start } from '@/lib/onboarding/newcomer-start'
import { cn } from '@/lib/utils'
import { useStartProductTour } from './product-tour'

/** The projects a person was added to, one press away on their first day; the tour is offered, never started over the page. */
export function NewcomerStart({ projects, moreProjects, offersTour }: Start): JSX.Element {
  const t = useTranslations(onboardingCopy, 'newcomer')
  const startTour = useStartProductTour()
  return (
    <section aria-labelledby="newcomer-start" className="mx-auto mt-1 flex w-full max-w-md flex-col items-center gap-3" data-testid="newcomer-start">
      <div className="bg-sheet rounded-surface w-full p-2 shadow-sm">
        <h2 id="newcomer-start" className="text-muted-foreground px-2 pt-1 pb-1.5 text-xs font-medium">
          {t('title')}
        </h2>
        <ul>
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
        {moreProjects > 0 && <p className="text-muted-foreground px-2 pt-1 pb-1.5 text-xs">{t('more', { count: moreProjects })}</p>}
      </div>
      {offersTour && (
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={startTour} data-attr="newcomer-tour-start" data-testid="newcomer-tour">
          {t('tour')}
        </Button>
      )}
    </section>
  )
}
