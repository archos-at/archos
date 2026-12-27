'use client'

import { useRef, useState, type JSX } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip, ChipLabel } from '@/components/ui/chip'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { FileSearchField, TOOL_ROW_SEARCH_CLASS } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { FILTER_GROUPS, isFiltering, NO_FILTERS, type DecisionFilters } from '../lib/filters'
import { FilterPanel, useFilterWords } from './filter-panel'

/** The search of the Ablage, as it stands on every place. Here it also offers the words that narrow the log. */
export function DecisionsSearch({
  phone,
  query,
  onQuery,
  choices,
  filters,
  onFilters,
  found,
}: {
  phone: boolean
  query: string
  onQuery: (query: string) => void
  choices: DecisionFilters
  filters: DecisionFilters
  onFilters: (filters: DecisionFilters) => void
  found: number
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const chosen = useRef(false)
  const choose = (next: DecisionFilters): void => {
    onFilters(next)
    if (phone) return
    chosen.current = true
    setOpen(false)
    box.current?.querySelector('input')?.focus()
    chosen.current = false
  }
  const field = (
    <FileSearchField
      className={phone ? 'flex-1' : 'w-full'}
      size={phone ? 'default' : 'sm'}
      value={query}
      onChange={(next) => {
        onQuery(next)
        if (!phone) setOpen(false)
      }}
      onSubmit={() => setOpen(false)}
      onClear={() => onQuery('')}
      placeholder={t(phone ? 'search.short' : 'search.placeholder')}
      searchLabel={t('search.label')}
      resetLabel={t('search.clear')}
    />
  )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        {phone ? (
          <div className="flex min-w-0 flex-1 items-center gap-2" data-testid="decisions-search">
            {field}
            <Button variant="secondary" size="icon" className="shrink-0" aria-label={t('filters.label')} aria-expanded={open} onClick={() => setOpen(!open)} data-attr="decisions-filter" data-testid="decisions-filter">
              <SlidersHorizontal className="size-4" aria-hidden />
            </Button>
          </div>
        ) : (
          <div className={TOOL_ROW_SEARCH_CLASS} ref={box} onFocus={() => !chosen.current && setOpen(true)} onClick={() => setOpen(true)} data-testid="decisions-search">
            {field}
          </div>
        )}
      </PopoverAnchor>
      <PopoverContent
        anchoredOnPhone
        align="start"
        className="flex max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) flex-col overflow-hidden p-0 md:min-w-[40rem]"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          setOpen(false)
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (event.target instanceof Element && event.target.closest('[data-testid=decisions-search]')) event.preventDefault()
        }}
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <FilterPanel choices={choices} filters={filters} onChange={choose} />
        </div>
        {phone && (
          <div className="border-t p-3">
            <Button className="w-full" onClick={() => setOpen(false)} data-attr="decisions-filter-show" data-testid="decisions-filter-show">
              {t('filters.show', { count: found })}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** Which words narrow the log, each gone with one press, and how much of it is left. */
export function ActiveFilters({ filters, found, all, over, onFilters }: { filters: DecisionFilters; found: number; all: number; /** How many more these words find among what no longer holds. */ over: number; onFilters: (filters: DecisionFilters) => void }): JSX.Element | null {
  const t = useTranslations(decisionsCopy)
  const words = useFilterWords()
  if (!isFiltering(filters)) return null
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="decisions-filtered">
      {FILTER_GROUPS.flatMap((group) =>
        filters[group].map((value) => (
          <Chip key={`${group}-${value}`} asChild variant="secondary" interactive size="md">
            <button
              type="button"
              onClick={() => onFilters({ ...filters, [group]: filters[group].filter((one) => one !== value) })}
              aria-label={t('filters.remove', { name: words(group, value) })}
              data-attr="decisions-filter-remove"
            >
              <ChipLabel>{words(group, value)}</ChipLabel>
              <X aria-hidden />
            </button>
          </Chip>
        ))
      )}
      <span className="text-muted-foreground text-sm tabular-nums">{t('filters.found', { count: found, all })}</span>
      {over > 0 && (
        <Button variant="ghost" size="sm" onClick={() => onFilters({ ...filters, standing: ['replaced'] })} data-attr="decisions-filter-over" data-testid="decisions-filter-over">
          {t('filters.over', { count: over })}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={() => onFilters(NO_FILTERS)} data-attr="decisions-filter-reset" data-testid="decisions-filter-reset">
        {t('filters.reset')}
      </Button>
    </div>
  )
}
