'use client'

import { useState, type JSX } from 'react'
import { Command, CommandInput, CommandItem, CommandItemIcon, CommandList, CommandStatus } from '@ui-sdk/react/command'
import { FileText, Globe, Scale, Unlink } from 'lucide-react'
import { POPUP_ITEM } from '@/components/ui/popup-look'
import { documentHitHref } from '@/features/search'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { readsAsFileName } from '@/lib/documents/display-name'
import { isTextFileName } from '@/lib/documents/text-file-name'
import type { PageView } from '@/lib/pages/page-wire'
import { isPageHit } from '@/lib/search/search-wire'
import { cn } from '@/lib/utils'
import { useLinkSearch } from '../hooks/use-link-search'
import type { Guideline } from '../lib/guidelines-named'
import { addressIn, leadsOutside, titleOfHit } from '../lib/link-address'
import { PageIcon } from './page-icon'

const MANY = 6
const ROW = cn(POPUP_ITEM, 'min-h-9 cursor-pointer')
const TEXTS = {
  link: { field: 'toolbar.linkField', list: 'toolbar.link', address: 'toolbar.linkTo' },
  citation: { field: 'citations.field', list: 'citations.choose', address: 'citations.fromAddress' },
} as const

export interface PageLink {
  readonly href: string
  readonly title?: string
  /** Whether what was found is read sheet by sheet; a page or another text has no page numbers. */
  readonly hasSheets?: boolean
}

/** Where a link goes or what is cited: an address that is typed or pasted, or a document found by its name. */
export function LinkField({
  current,
  page,
  purpose = 'link',
  withOwn = false,
  className,
  guidelines,
  onLink,
  onGuideline,
  onRemove,
  onLeave,
}: {
  current: string | null
  page: Pick<PageView, 'projectId' | 'links' | 'linkedFrom'>
  purpose?: keyof typeof TEXTS
  withOwn?: boolean
  className?: string
  /** What the base knowledge holds under these words. */
  guidelines?: (query: string) => readonly Guideline[]
  onLink: (link: PageLink) => void
  onGuideline?: (guideline: Guideline) => void
  onRemove?: () => void
  onLeave: () => void
}): JSX.Element {
  const texts = TEXTS[purpose]
  const t = useTranslations(pagesCopy)
  const [typed, setTyped] = useState(() => (current && leadsOutside(current) ? current : ''))
  const query = typed.trim()
  const address = addressIn(query)
  const { documents, isLoading, failed } = useLinkSearch(address ? '' : query, page.projectId, MANY, withOwn)
  const nearby = query === '' ? [...page.links, ...page.linkedFrom].filter(({ id }, index, all) => all.findIndex((other) => other.id === id) === index).slice(0, MANY) : []
  const found = [
    ...nearby.map(({ id, title, href, icon }) => ({ id, title, href, icon, isPage: !readsAsFileName(title), hasSheets: readsAsFileName(title) && !isTextFileName(title), place: null })),
    ...documents.map((hit) => ({ id: hit.id, title: titleOfHit(hit), href: documentHitHref({ id: hit.id, shelf: hit.shelf, projectId: hit.projectId }), icon: hit.pageIcon ?? null, isPage: isPageHit(hit), hasSheets: !isTextFileName(hit.filename), place: hit.projectName ?? null })),
  ]
  const known = address ? [] : (guidelines?.(query) ?? [])
  return (
    <Command
      query={typed}
      onQueryChange={setTyped}
      filter={false}
      autoHighlight
      loop
      status={isLoading ? 'loading' : 'idle'}
      className={cn('bg-popover text-popover-foreground rounded-surface w-80 max-w-[calc(100vw-1rem)] p-1 shadow-md contrast-more:border', className)}
      data-testid="page-link-field"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onLeave()
      }}
    >
      <CommandInput
        autoFocus
        aria-label={t(texts.field)}
        placeholder={t(texts.field)}
        className="placeholder:text-muted-foreground h-9 w-full bg-transparent px-2.5 text-sm outline-none! pointer-coarse:h-11 pointer-coarse:text-base"
        onFocus={(event) => event.currentTarget.select()}
      />
      <CommandList aria-label={t(texts.list)} className="max-h-64 overflow-y-auto">
        {address && (
          <CommandItem value="address" label={address} className={ROW} data-attr="page-link-address" onSelect={() => onLink({ href: address })}>
            <CommandItemIcon>
              <Globe aria-hidden />
            </CommandItemIcon>
            <span className="min-w-0 truncate">{t(texts.address, { address })}</span>
          </CommandItem>
        )}
        {found.map(({ id, title, href, icon, isPage, hasSheets, place }) => (
          <CommandItem key={id} value={id} label={title} className={ROW} data-attr="page-link-page" onSelect={() => onLink({ href, title, hasSheets })}>
            <CommandItemIcon>{isPage ? <PageIcon icon={icon} /> : <FileText aria-hidden />}</CommandItemIcon>
            <span className="min-w-0 truncate">{title}</span>
            {place && <span className="text-muted-foreground ml-auto max-w-[40%] shrink-0 truncate pl-3 text-xs">{place}</span>}
          </CommandItem>
        ))}
        {known.map((guideline) => (
          <CommandItem key={guideline.fileName} value={`guideline:${guideline.fileName}`} label={guideline.title} className={ROW} data-attr="page-citation-guideline" onSelect={() => onGuideline?.(guideline)}>
            <CommandItemIcon>
              <Scale aria-hidden />
            </CommandItemIcon>
            <span className="min-w-0 truncate">{guideline.title}</span>
            <span className="text-muted-foreground ml-auto max-w-[40%] shrink-0 truncate pl-3 text-xs">{t('citations.guideline')}</span>
          </CommandItem>
        ))}
        {current && onRemove && (
          <CommandItem value="remove" label={t('toolbar.linkRemove')} className={ROW} data-attr="page-link-remove" onSelect={onRemove}>
            <CommandItemIcon>
              <Unlink aria-hidden />
            </CommandItemIcon>
            {t('toolbar.linkRemove')}
          </CommandItem>
        )}
      </CommandList>
      <CommandStatus className="text-muted-foreground px-2.5 py-2 text-sm empty:hidden">
        {query === '' || address || found.length + known.length > 0 ? '' : t(isLoading ? 'menu.searching' : failed ? 'picker.failed' : 'menu.empty')}
      </CommandStatus>
    </Command>
  )
}
