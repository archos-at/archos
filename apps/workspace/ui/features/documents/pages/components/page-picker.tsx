'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { Check } from 'lucide-react'
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { usePageChoices, type PageChoice, type PagesOffered } from '../hooks/use-page-choices'
import { PageIcon } from './page-icon'

export interface PagePickerProps extends PagesOffered {
  label: string
  /** The pages that already hold what is being added. */
  holding?: ReadonlySet<string>
  onPick: (page: PageChoice) => void
}

/** Focuses its search field, or on a touch screen its list, so that no keyboard covers the pages. */
export function PagePicker({ label, holding, onPick, ...offered }: PagePickerProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const tNav = useTranslations(navCopy)
  const [typed, setTyped] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const finePointer = window.matchMedia?.('(pointer: fine)').matches !== false
    ;(finePointer ? field : list).current?.focus()
  }, [])
  const { recent, others, isLoading, failed } = usePageChoices(typed, offered)
  const isEmpty = recent.length + others.length === 0
  const placeOf = ({ shelf, projectName }: PageChoice): string | null =>
    projectName ?? (shelf === 'personal' ? tNav('personalShelf') : shelf === 'office_shelf' ? tNav('sections.officeShelf') : null)

  const row = (page: PageChoice): JSX.Element => {
    const place = offered.shelf ? null : placeOf(page)
    return (
      <CommandItem key={page.id} value={page.id} onSelect={() => onPick(page)} className="pointer-coarse:min-h-11" data-testid="page-picker-page" data-attr="page-picker-page">
        <PageIcon icon={page.icon} />
        <span className="min-w-0 flex-1 truncate">{page.title}</span>
        {place && <span className="text-muted-foreground max-w-2/5 shrink-0 truncate text-xs">{place}</span>}
        {holding?.has(page.id) && <Check className="text-muted-foreground size-4" role="img" aria-label={t('picker.holdsIt')} />}
      </CommandItem>
    )
  }

  return (
    <Command
      ref={list}
      tabIndex={-1}
      shouldFilter={false}
      loop
      label={label}
      className="rounded-control bg-transparent [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium"
    >
      <CommandInput
        ref={field}
        value={typed}
        onValueChange={setTyped}
        busy={isLoading}
        placeholder={t('picker.search')}
        aria-label={t('picker.search')}
        data-testid="page-picker-search"
      />
      <div>
        <CommandList className="max-h-[min(20rem,50dvh)]">
          {recent.length > 0 && <CommandGroup heading={t('picker.recent')}>{recent.map(row)}</CommandGroup>}
          {others.length > 0 && <CommandGroup heading={t(typed.trim() ? 'picker.found' : 'picker.newest')}>{others.map(row)}</CommandGroup>}
          {isEmpty && isLoading && (
            <div className="flex flex-col gap-3 px-3 py-3" aria-hidden>
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-4 w-2/5" />
            </div>
          )}
        </CommandList>
      </div>
      <p role="status" className={isEmpty && !isLoading ? 'text-muted-foreground px-3 pt-3 pb-4 text-sm text-pretty' : 'sr-only'} data-testid="page-picker-status">
        {isEmpty && !isLoading ? t(failed ? 'picker.failed' : typed.trim() ? 'picker.nothingFound' : offered.shelf ? 'picker.noOtherPages' : 'picker.noPages') : ''}
      </p>
    </Command>
  )
}
