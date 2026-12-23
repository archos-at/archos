'use client'

import { useState, type JSX } from 'react'
import { Command, CommandInput, CommandItem, CommandItemIcon, CommandList, CommandStatus } from '@ui-sdk/react/command'
import { FileText, Globe, Unlink } from 'lucide-react'
import { POPUP_ITEM } from '@/components/ui/popup-look'
import { documentHitHref } from '@/features/search'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { readsAsFileName } from '@/lib/documents/display-name'
import type { PageView } from '@/lib/pages/page-wire'
import { cn } from '@/lib/utils'
import { useLinkSearch } from '../hooks/use-link-search'
import { addressIn, isPageHit, leadsOutside, titleOfHit } from '../lib/link-address'
import { PageIcon } from './page-icon'

const MANY = 6
const ROW = cn(POPUP_ITEM, 'min-h-9 cursor-pointer')

export interface PageLink {
  readonly href: string
  readonly title?: string
}

/** Where a link goes: an address that is typed or pasted, or a page found by its name. */
export function LinkField({
  current,
  page,
  onLink,
  onRemove,
  onLeave,
}: {
  current: string | null
  page: Pick<PageView, 'projectId' | 'links' | 'linkedFrom'>
  onLink: (link: PageLink) => void
  onRemove: () => void
  onLeave: () => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [typed, setTyped] = useState(() => (current && leadsOutside(current) ? current : ''))
  const query = typed.trim()
  const address = addressIn(query)
  const { documents, isLoading } = useLinkSearch(address ? '' : query, page.projectId, MANY)
  const nearby = query === '' ? [...page.links, ...page.linkedFrom].filter(({ id }, index, all) => all.findIndex((other) => other.id === id) === index).slice(0, MANY) : []
  const found = [
    ...nearby.map(({ id, title, href, icon }) => ({ id, title, href, icon, isPage: !readsAsFileName(title), place: null })),
    ...documents.map((hit) => ({ id: hit.id, title: titleOfHit(hit), href: documentHitHref({ id: hit.id, shelf: hit.shelf, projectId: hit.projectId }), icon: hit.pageIcon ?? null, isPage: isPageHit(hit), place: hit.projectName ?? null })),
  ]
  return (
    <Command
      query={typed}
      onQueryChange={setTyped}
      filter={false}
      autoHighlight
      loop
      status={isLoading ? 'loading' : 'idle'}
      className="bg-popover text-popover-foreground rounded-surface w-80 max-w-[calc(100vw-1rem)] p-1 shadow-md contrast-more:border"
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
        aria-label={t('toolbar.linkField')}
        placeholder={t('toolbar.linkField')}
        className="placeholder:text-muted-foreground h-9 w-full bg-transparent px-2.5 text-sm outline-none! pointer-coarse:h-11 pointer-coarse:text-base"
        onFocus={(event) => event.currentTarget.select()}
      />
      <CommandList aria-label={t('toolbar.link')} className="max-h-64 overflow-y-auto">
        {address && (
          <CommandItem value="address" label={address} className={ROW} data-attr="page-link-address" onSelect={() => onLink({ href: address })}>
            <CommandItemIcon>
              <Globe aria-hidden />
            </CommandItemIcon>
            <span className="min-w-0 truncate">{t('toolbar.linkTo', { address })}</span>
          </CommandItem>
        )}
        {found.map(({ id, title, href, icon, isPage, place }) => (
          <CommandItem key={id} value={id} label={title} className={ROW} data-attr="page-link-page" onSelect={() => onLink({ href, title })}>
            <CommandItemIcon>{isPage ? <PageIcon icon={icon} /> : <FileText aria-hidden />}</CommandItemIcon>
            <span className="min-w-0 truncate">{title}</span>
            {place && <span className="text-muted-foreground ml-auto max-w-[40%] shrink-0 truncate pl-3 text-xs">{place}</span>}
          </CommandItem>
        ))}
        {current && (
          <CommandItem value="remove" label={t('toolbar.linkRemove')} className={ROW} data-attr="page-link-remove" onSelect={onRemove}>
            <CommandItemIcon>
              <Unlink aria-hidden />
            </CommandItemIcon>
            {t('toolbar.linkRemove')}
          </CommandItem>
        )}
      </CommandList>
      <CommandStatus className="text-muted-foreground px-2.5 py-2 text-sm empty:hidden">
        {query === '' || address || found.length > 0 ? '' : t(isLoading ? 'menu.searching' : 'menu.empty')}
      </CommandStatus>
    </Command>
  )
}
