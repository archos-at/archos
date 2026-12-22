'use client'

import type { JSX } from 'react'
import { FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { intakeReadingStepCopy } from '@/i18n/namespaces/intake-reading-step'
import type { FoundValue } from './found-values'

export function FoundValuesFeed({
  values,
  heading,
  total,
  onShowAll,
}: {
  values: readonly FoundValue[]
  heading: string
  total: number
  onShowAll: () => void
}): JSX.Element {
  const t = useTranslations(intakeReadingStepCopy)
  return (
    <section aria-labelledby="reading-found-heading" data-testid="reading-found">
      <div className="flex items-baseline justify-between gap-3">
        <SectionLabel as="h2" id="reading-found-heading">
          {heading}
        </SectionLabel>
        {total > values.length && (
          <Button type="button" variant="inline" className="text-muted-foreground text-sm font-normal" onClick={onShowAll}>
            {t('found.all', { count: total })}
          </Button>
        )}
      </div>
      <ul className="divide-border/70 border-border/70 mt-3 divide-y border-t">
        {values.map((value) => (
          <li
            key={value.key}
            className="flex min-h-12 items-center gap-3 py-2 text-[15px]"
            data-testid="reading-found-value"
            data-fresh={value.fresh || undefined}
          >
            <span className="text-muted-foreground line-clamp-2 w-[112px] shrink-0 hyphens-auto break-words md:w-[148px]" title={value.label}>
              {value.label}
            </span>
            <span className="min-w-0 flex-1 md:flex md:items-center md:gap-3">
              <span className="block break-words font-medium">{value.display}</span>
              <Chip variant="muted" className="bg-source-project-tint text-source-project-text rounded-control mt-1 min-w-0 md:ml-auto md:mt-0 md:max-w-[55%] md:shrink-0" title={value.source.fileName}>
                <FileText aria-hidden />
                <MiddleTruncate
                  text={value.source.page === null ? value.source.name : t('found.source', { name: value.source.name, page: value.source.page })}
                />
              </Chip>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
