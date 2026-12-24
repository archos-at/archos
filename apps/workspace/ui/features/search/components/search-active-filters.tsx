'use client'

import { useState, type JSX } from 'react'

import { PresentChips } from '@/components/motion/presence-list'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { useSearchLabels } from '../hooks/use-search-labels'
import { activeFilters, clearFilters } from '../lib/active-filters'
import type { SearchUrlState } from '../lib/search-url'
import { ActiveFilters, RemovableChip } from './search-atoms'

export function SearchActiveFilters({
  state,
  onChange,
  projectName,
}: {
  state: SearchUrlState
  onChange: (next: SearchUrlState) => void
  projectName: (id: string) => string | null
}): JSX.Element {
  const t = useTranslations(searchCopy, 'filters')
  const labels = useSearchLabels()
  const [lastFiltered, setLastFiltered] = useState(state)
  const filtered = activeFilters(state).length > 0
  if (filtered && state !== lastFiltered) setLastFiltered(state)
  const filters = activeFilters(filtered ? state : lastFiltered)
  return (
    <Collapsible asChild open={filtered}>
      <CollapsibleContent>
        <ActiveFilters>
          <PresentChips>
            {filters.map((filter) => {
              const label = labels.activeFilter(filter, projectName)
              return <RemovableChip key={filter.id} label={label} removeLabel={t('remove', { label })} onRemove={() => onChange(filter.next)} />
            })}
          </PresentChips>
          {filters.length > 1 ? (
            <Button type="button" variant="link" size="sm" onClick={() => onChange(clearFilters(state))} data-testid="search-clear-filters">
              {/* On a phone the short words keep it on the chips' line rather than a line of its own. */}
              <span className="max-sm:hidden">{t('clearAll')}</span>
              <span className="sm:hidden">{t('clearAllShort')}</span>
            </Button>
          ) : null}
        </ActiveFilters>
      </CollapsibleContent>
    </Collapsible>
  )
}
