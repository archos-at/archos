'use client'

import { Fragment, type FC } from 'react'
import Link from 'next/link'
import { ChevronRight, NotebookText } from 'lucide-react'
import { toast } from 'sonner'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useOpenInPlace } from '@/features/documents/chat-card-parts'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { documentTitle } from '@/lib/documents/display-name'
import { cn } from '@/lib/utils'
import type { PageCardData } from '@/shared/cards/schemas'
import type { LivePage, PageHere } from '../hooks/use-live-page'

export type SaidPage = Pick<PageCardData, 'document_id' | 'change' | 'title' | 'icon'>

export interface PageName {
  title: string | null
  icon: string | null
}

export const pageName = (said: SaidPage, page: LivePage): PageName =>
  page.state === 'here'
    ? { title: documentTitle(page.file), icon: page.file.pageFacts?.icon ?? null }
    : { title: said.title?.trim() || null, icon: said.icon?.trim() || null }

export const PageSign: FC<{ icon: string | null; className?: string }> = ({ icon, className }) =>
  icon ? (
    <span aria-hidden className={cn('shrink-0 leading-none', className)}>
      {icon}
    </span>
  ) : (
    <NotebookText aria-hidden strokeWidth={1.75} className={cn('text-muted-foreground size-[1.1em] shrink-0', className)} />
  )

export const PageWay: FC<{ page: PageHere; className?: string }> = ({ page, className }) => {
  const t = useTranslations(chatCopy)
  const names = page.shelf === 'project' ? page.names : [t(`cards.page.shelf.${page.shelf}`), ...page.names]
  const shown = names.length > 0 ? names : [t(`cards.page.shelf.${page.shelf}`)]
  return (
    <span data-testid="page-card-place" className={cn('flex min-w-0 items-center gap-1', className)}>
      {shown.map((name, at) => (
        <Fragment key={at}>
          {at > 0 && <ChevronRight aria-hidden className="size-3 shrink-0 opacity-60" />}
          <span className="truncate">{name}</span>
        </Fragment>
      ))}
    </span>
  )
}

export const OpenPageLink: FC<{ href: string; labelledBy: string; attr: string; className?: string }> = ({ href, labelledBy, attr, className }) => {
  const t = useTranslations(chatCopy)
  const open = useOpenInPlace(() => toast.error(t('cards.page.gone')))
  return (
    <Link
      href={href}
      prefetch={false}
      data-attr={attr}
      data-testid="page-card-open"
      aria-labelledby={labelledBy}
      onClick={(event) => open(event, href)}
      className={cn('absolute inset-0 z-10', FOCUS_RING, className)}
    />
  )
}
