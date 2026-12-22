'use client'

import type { JSX, ReactNode } from 'react'
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { InboxMatter, InboxProjectNews } from '../lib/inbox-matters'

const SHOWN = 4

export interface InboxNewsBlockProps {
  block: InboxProjectNews
  onFinish: (block: InboxProjectNews) => void
  /** Kept in sight although the block is folded, because it is open. */
  openKey: string | null
  children: (matter: InboxMatter) => ReactNode
}

/** What happened in one project, read in one look and put away with one press. */
export function InboxNewsBlock({ block, onFinish, openKey, children }: InboxNewsBlockProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const [all, setAll] = useState(false)
  const name = block.projectName ?? t('inbox.page.personal')
  const shown = block.matters.filter((matter, index) => all || index < SHOWN || matter.key === openKey)
  const folded = block.matters.length - shown.length
  return (
    <section aria-label={name} data-testid="inbox-news-block" className="border-base border-t pt-3">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 className="text-foreground min-w-0 truncate text-sm font-medium">{name}</h3>
        <Button variant="ghost" size="sm" className="text-muted-foreground shrink-0" onClick={() => onFinish(block)} aria-label={t('inbox.news.gotItLabel', { project: name })} data-testid="inbox-news-finish" data-attr="inbox-news-finish">
          <Check aria-hidden />
          {t('inbox.news.gotIt')}
        </Button>
      </div>
      <ul className="-mx-2 flex flex-col">
        {shown.map((matter) => (
          <li key={matter.key}>{children(matter)}</li>
        ))}
      </ul>
      {folded > 0 && (
        <Button variant="ghost" size="sm" className="text-muted-foreground -ml-2" onClick={() => setAll(true)} data-testid="inbox-news-more">
          {t('inbox.news.more', { count: folded })}
        </Button>
      )}
    </section>
  )
}
