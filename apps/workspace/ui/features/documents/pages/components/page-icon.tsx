'use client'

import { useMemo, useRef, useState, type JSX } from 'react'
import { createParts } from '@ui-sdk/react/primitive'
import { NotebookText, SmilePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { focusPanelUnderFinger } from '@/components/ui/overlay-focus'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SearchField } from '@/components/ui/search-field'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { iconChoices } from '../lib/icon-choices'
import { iconsFor, offeredIcons } from '../lib/offered-icons'

const { Root: IconChoices, Icon } = createParts(iconChoices, { root: 'div', icon: 'button' })

/** What stands before a page's title in lists and links: its own icon, or the sign of a page. */
export function PageIcon({ icon, className }: { icon: string | null | undefined; className?: string }): JSX.Element {
  if (!icon) return <NotebookText className={cn('text-muted-foreground size-4 shrink-0', className)} aria-hidden />
  return (
    <span aria-hidden className={cn('inline-grid size-4 shrink-0 place-items-center text-sm leading-none', className)}>
      {icon}
    </span>
  )
}

export function IconPicker({ chosen, onPick }: { chosen: string | null; onPick: (icon: string | null) => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [query, setQuery] = useState('')
  const choices = useRef<HTMLDivElement>(null)
  const offered = useMemo(() => offeredIcons(t('icon.offered')), [t])
  const found = iconsFor(query, offered)
  return (
    <>
      <div className="flex items-center gap-1 p-2 pb-1">
        <SearchField
          value={query}
          label={t('icon.search')}
          placeholder={t('icon.search')}
          className="min-w-0 flex-1"
          onChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && query.trim() !== '' && found[0]) {
              event.preventDefault()
              onPick(found[0].icon)
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              choices.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
            }
          }}
        />
        {chosen && (
          <Button type="button" variant="ghost" size="sm" data-attr="page-icon-remove" onClick={() => onPick(null)}>
            {t('icon.remove')}
          </Button>
        )}
      </div>
      <IconChoices ref={choices} aria-label={t('icon.change')} className="grid max-h-64 grid-cols-9 gap-0.5 overflow-y-auto p-2 pt-1 pointer-coarse:grid-cols-7">
        {found.map(({ icon, words }) => (
          <Icon
            key={icon}
            value={icon}
            aria-label={words}
            aria-pressed={icon === chosen}
            title={words}
            data-attr="page-icon-pick"
            className="hover:bg-hover aria-pressed:bg-accent rounded-control grid aspect-square place-items-center text-xl leading-none"
            onClick={() => onPick(icon)}
          >
            {icon}
          </Icon>
        ))}
      </IconChoices>
      <p role="status" className="text-muted-foreground px-3 pb-3 text-sm empty:hidden">
        {found.length === 0 ? t('icon.empty') : ''}
      </p>
    </>
  )
}

/** The icon above the title: chosen, changed and taken off in place. */
export function PageIconField({ icon, editable, onChange }: { icon: string | null; editable: boolean; onChange: (icon: string | null) => void }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const [open, setOpen] = useState(false)
  if (!editable) return icon ? <p className="mb-2 text-5xl leading-none">{icon}</p> : null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {icon ? (
          <button type="button" aria-label={t('icon.change')} title={t('icon.change')} className="arrives hover:bg-hover rounded-surface -ml-1.5 mb-1 grid size-16 place-items-center text-5xl leading-none" data-attr="page-icon-change" data-testid="page-icon">
            {icon}
          </button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground -ml-2 mb-1 opacity-0 transition-opacity group-hover/head:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
            data-attr="page-icon-add"
            data-testid="page-icon-add"
          >
            <SmilePlus aria-hidden />
            {t('icon.add')}
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-88 p-0" onOpenAutoFocus={focusPanelUnderFinger} data-testid="page-icon-picker">
        <IconPicker
          chosen={icon}
          onPick={(picked) => {
            setOpen(false)
            onChange(picked)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
