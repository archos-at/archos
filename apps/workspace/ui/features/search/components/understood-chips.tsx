'use client'

import type { JSX } from 'react'

import { PresentChips } from '@/components/motion/presence-list'
import { useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { withoutToken } from '@/lib/search/query-syntax'
import type { SearchSyntaxPart, SearchUnderstood } from '@/lib/search/search-wire'
import { cn } from '@/lib/utils'
import { ActiveFilters, RemovableChip } from './search-atoms'

type Translate = (key: string, values?: Record<string, string | number>) => string

export function understoodLabel(t: Translate, part: SearchSyntaxPart): string {
  const value = part.kind === 'fileType' ? part.value.toUpperCase() : part.value
  return t(`understood.${part.kind}`, { value })
}

export function understoodNone(t: Translate, understood: SearchUnderstood | undefined, here: boolean, locale: string): string | null {
  const parts = understood?.parts ?? []
  if (parts.length === 0) return null
  if (understood?.terms.length === 0 && parts.every((part) => part.kind === 'fileType')) {
    const types = new Intl.ListFormat(locale, { type: 'disjunction' }).format(parts.map((part) => part.value.toUpperCase()))
    return t(here ? 'understood.noFileTypeHere' : 'understood.noFileTypeOffice', { type: types })
  }
  const listed = new Intl.ListFormat(locale, { type: 'conjunction' }).format(parts.map((part) => understoodLabel(t, part)))
  return t('understood.none', { parts: listed })
}

export function UnderstoodChips({
  understood,
  text,
  onText,
  className,
}: {
  understood: SearchUnderstood | undefined
  text: string
  onText: (next: string) => void
  className?: string
}): JSX.Element | null {
  const t = useTranslations(searchCopy)
  const parts = understood?.parts ?? []
  if (parts.length === 0) return null
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)} data-testid="search-understood">
      <span className="shrink-0 text-xs text-muted-foreground">{t('understood.label')}</span>
      <ActiveFilters>
        <PresentChips>
          {parts.map((part, index) => {
            const label = understoodLabel(t, part)
            return (
              <RemovableChip
                key={`${part.kind}:${part.token}:${parts.slice(0, index).filter((earlier) => earlier.kind === part.kind && earlier.token === part.token).length}`}
                label={label}
                removeLabel={t('understood.remove', { token: part.token })}
                onRemove={() => onText(withoutToken(text, part.token))}
              />
            )
          })}
        </PresentChips>
      </ActiveFilters>
    </div>
  )
}
