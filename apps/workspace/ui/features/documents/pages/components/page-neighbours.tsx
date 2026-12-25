'use client'

import type { JSX, ReactNode } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { PageRef, PageView } from '@/lib/pages/page-wire'
import { cn } from '@/lib/utils'
import { isPlainClick } from '@/shared/utils/plain-click'
import { useNewPage } from '../../hooks/use-new-page'
import { BLOCK_ROW } from '../blocks/block-frame'
import { hrefOfDocument, shelfOfPage } from '../lib/page-place'
import { useShownTitle } from '../lib/shown-titles'
import { PageIcon } from './page-icon'

type Open = (href: string) => void

function PageLink({ href, openDocument, className, children, ...marks }: { href: string; openDocument: Open; className: string; children: ReactNode; 'data-attr': string; 'data-testid'?: string }): JSX.Element {
  return (
    <a
      href={href}
      className={className}
      {...marks}
      onClick={(event) => {
        if (!isPlainClick(event)) return
        event.preventDefault()
        openDocument(href)
      }}
    >
      {children}
    </a>
  )
}

/** The page this one is made in, and the pages made beside it. */
export function PagesBeside({ page, parent, openDocument }: { page: PageView; parent: PageRef; openDocument: Open }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const ownTitle = useShownTitle(page.id)
  const label = t('beside', { title: parent.title })
  return (
    <span className="flex min-w-0 items-center gap-0.5">
      <PageLink
        href={parent.href}
        openDocument={openDocument}
        className="hover:text-foreground min-w-0 truncate underline-offset-4 hover:underline pointer-coarse:py-3.5"
        data-attr="page-parent-open"
        data-testid="page-parent"
      >
        {t('parent', { title: parent.title })}
      </PageLink>
      {page.siblings.length > 1 && (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={label}
            className="hover:bg-hover hover:text-foreground rounded-control grid size-6 shrink-0 place-items-center pointer-coarse:size-11"
            data-attr="page-siblings"
            data-testid="page-siblings"
          >
            <ChevronDown className="size-3.5" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
            <DropdownMenuLabel>{label}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={page.id}>
              {page.siblings.map(({ id, title, href, icon }) => (
                <DropdownMenuRadioItem key={id} value={id} data-attr="page-sibling-open" onSelect={() => id !== page.id && openDocument(href)}>
                  <PageIcon icon={icon} />
                  <span className="min-w-0 truncate">{(id === page.id && ownTitle) || title}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )
}

const PageRows = ({ pages, attr, openDocument }: { pages: readonly PageRef[]; attr: string; openDocument: Open }): JSX.Element => (
  <ul className="list-none">
    {pages.map(({ id, title, href, icon }) => (
      <li key={id}>
        <PageLink href={href} openDocument={openDocument} className={cn(BLOCK_ROW, 'text-foreground')} data-attr={attr}>
          <PageIcon icon={icon} />
          <span className="min-w-0 truncate">{title}</span>
        </PageLink>
      </li>
    ))}
  </ul>
)

/** The pages made in this one that its text does not show already, and a way to make the next. */
export function PagesInside({ page, mayAdd, openDocument }: { page: PageView; mayAdd: boolean; openDocument: Open }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const { creating, create } = useNewPage({
    shelf: shelfOfPage(page),
    folderId: page.folderId,
    parentId: page.id,
    onCreated: (made) => openDocument(hrefOfDocument(made, made.id)),
  })
  const inText = new Set(page.links.map(({ id }) => id))
  const rest = page.children.filter(({ id }) => !inText.has(id))
  if (rest.length === 0 && !mayAdd) return null
  return (
    <section aria-label={t('inside.title')} data-testid="page-children">
      {rest.length > 0 && <h2 className="px-2 pb-1 text-xs">{t('inside.title')}</h2>}
      <PageRows pages={rest} attr="page-child-open" openDocument={openDocument} />
      {mayAdd && (
        <button type="button" className={cn(BLOCK_ROW, 'text-muted-foreground w-full')} aria-busy={creating || undefined} data-attr="page-child-create" data-testid="page-child-create" onClick={() => void create()}>
          <Plus className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{t('inside.create')}</span>
        </button>
      )}
    </section>
  )
}

export function PagesLinkingHere({ pages, openDocument }: { pages: readonly PageRef[]; openDocument: Open }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  if (pages.length === 0) return null
  return (
    <section aria-label={t('linkedFrom.title')} className="border-hairline border-t pt-4" data-testid="page-linked-from">
      <h2 className="px-2 pb-1 text-xs">{pages.length === 1 ? t('linkedFrom.one') : t('linkedFrom.other', { count: pages.length })}</h2>
      <PageRows pages={pages} attr="page-backlink-open" openDocument={openDocument} />
    </section>
  )
}
