'use client'

import type { JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { ClipboardList, HardHat, LayoutDashboard, Scale, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { startersFor, startWith, type PageStarter } from '../lib/page-starters'
import { PAGE_GUTTER } from '../lib/page-surface'

const ICONS: Record<PageStarter, LucideIcon> = { meeting: ClipboardList, visit: HardHat, decision: Scale, overview: LayoutDashboard }

/** What an empty page can begin as; gone with the first letter. */
export function PageStarters({ editor, projectId, onStart }: { editor: Editor; projectId: string | null; onStart: (title: string) => void }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const isEmpty = useEditorState({ editor, selector: ({ editor: { isEmpty: empty } }) => empty })
  if (!isEmpty) return null
  const start = (starter: PageStarter): void => {
    startWith(editor, t(`starters.${starter}.text`), projectId)
    onStart(t(`starters.${starter}.title`, { date: formatDate(new Date().toISOString(), locale) }))
  }
  return (
    <div role="group" aria-label={t('starters.label')} className={cn(PAGE_GUTTER, 'pointer-events-none absolute inset-x-0 top-12')} data-testid="page-starters">
      <p className="text-muted-foreground mb-2 text-xs">{t('starters.label')}</p>
      <div className="pointer-events-auto flex flex-wrap gap-2">
        {startersFor({ projectId }).map((starter) => {
          const Icon = ICONS[starter]
          return (
            <Button key={starter} type="button" variant="secondary" size="sm" data-attr={`page-start-${starter}`} onClick={() => start(starter)}>
              <Icon aria-hidden />
              {t(`starters.${starter}.name`)}
            </Button>
          )
        })}
      </div>
    </div>
  )
}
