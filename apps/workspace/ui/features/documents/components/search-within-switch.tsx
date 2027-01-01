'use client'

import type { JSX } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { SearchWithin } from '@/features/search'

export function SearchWithinSwitch({
  value,
  onChange,
  className,
}: {
  value: SearchWithin
  onChange: (next: SearchWithin) => void
  className?: string
}): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <ToggleGroup
      type="single"
      segmented
      size="sm"
      value={value}
      onValueChange={(next: string) => {
        if (next === 'folder' || next === 'shelf') onChange(next)
      }}
      aria-label={t('browser.within.label')}
      className={cn('arrives shrink-0', className)}
      data-testid="search-within"
    >
      <ToggleGroupItem value="folder" className="h-7 whitespace-nowrap" data-testid="search-within-folder" data-attr="files-search-within-folder">
        {t('browser.within.folder')}
      </ToggleGroupItem>
      <ToggleGroupItem value="shelf" className="h-7 whitespace-nowrap" data-testid="search-within-shelf" data-attr="files-search-within-shelf">
        {t('browser.within.shelf')}
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
