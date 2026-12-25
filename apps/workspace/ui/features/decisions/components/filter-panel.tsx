'use client'

import type { JSX } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { FILTER_GROUPS, FILTER_STANDINGS, LAST_SPANS, type DecisionFilters, type FilterGroup } from '../lib/filters'

/** What a filter is called, on the panel and on the chip that shows it is on. */
export function useFilterWords(): (group: FilterGroup, value: string) => string {
  const t = useTranslations(decisionsCopy)
  return (group, value) => {
    if (group === 'standing') return t(`filters.${FILTER_STANDINGS.find((standing) => standing === value) ?? 'confirmed'}`)
    if (group === 'when' && LAST_SPANS.includes(value)) return t(value === 'last7' ? 'filters.last7' : 'filters.last30')
    return value
  }
}

export function FilterPanel({ choices, filters, query, onChange }: { choices: DecisionFilters; filters: DecisionFilters; query: string; onChange: (filters: DecisionFilters) => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const words = useFilterWords()
  const typed = query.trim().toLocaleLowerCase('de')
  return (
    <div className="flex flex-col gap-4 md:gap-3" data-testid="decision-filters">
      {FILTER_GROUPS.map((group) => {
        const offered = choices[group].filter((value) => typed === '' || words(group, value).toLocaleLowerCase('de').includes(typed))
        if (offered.length === 0) return null
        return (
          <div key={group} className="flex flex-col gap-1 md:flex-row md:gap-4">
            <span className="text-muted-foreground shrink-0 text-sm md:w-28 md:leading-8">{t(`filters.${group}`)}</span>
            <ToggleGroup
              type="multiple"
              value={[...filters[group]]}
              onValueChange={(next) => onChange({ ...filters, [group]: next })}
              size="sm"
              className="-mx-2 flex-1 gap-0.5 [&>button]:min-w-0 [&>button]:px-2 [&>button]:text-sm [&>button]:font-normal [&>button]:text-foreground pointer-coarse:[&>button]:h-10 pointer-coarse:[&>button]:text-base"
              aria-label={t(`filters.${group}`)}
              data-testid={`decision-filter-${group}`}
            >
              {offered.map((value) => (
                <ToggleGroupItem key={value} value={value} data-attr={`decision-filter-${group}`}>
                  {words(group, value)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        )
      })}
    </div>
  )
}
