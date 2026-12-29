'use client'

import { type JSX } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { CircleDot } from 'lucide-react'
import { useLocale, useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { listProjectAnnotations } from '@/lib/annotations/client'
import { formatCalendarDay, localCalendarDay } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useLoaded } from '../hooks/use-loaded'
import { BLOCK_SHEET, SELECTED_BLOCK } from './block-frame'

const SHOWN = 6
const REFRESH_MS = 60_000

interface Point {
  id: string
  text: string
  who: string | null
  due: string | null
}

async function openPointsOf(projectId: string): Promise<Point[]> {
  const { issues, marks } = await listProjectAnnotations(projectId, { status: 'open' }, { limit: SHOWN })
  const fromMarks = marks.map((mark): Point => ({ id: mark.id, text: mark.body, who: mark.assigneeName ?? null, due: mark.dueOn ?? null }))
  const fromIssues = issues.map((issue): Point => ({ id: issue.id, text: issue.body, who: issue.assigneeName, due: issue.dueOn }))
  return [...fromIssues, ...fromMarks]
}

export function OpenPointsBlock({ node, editor, selected }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const projectId = String(node.attrs.project)
  const { state, value: points } = useLoaded(projectId, () => openPointsOf(projectId), { everyMs: REFRESH_MS })
  const today = localCalendarDay()
  return (
    <NodeViewWrapper
      className={cn('my-2 overflow-hidden shadow-xs', BLOCK_SHEET, SELECTED_BLOCK)}
      data-selected={selected && editor.isEditable}
      data-testid="page-open-points"
      contentEditable={false}
    >
      <div className="flex items-baseline justify-between gap-3 px-4 pt-3 pb-1.5">
        <span className="min-w-0 truncate text-sm font-medium">{node.attrs.label ? `${t('openPoints.title')}, ${String(node.attrs.label)}` : t('openPoints.title')}</span>
        <a
          href={`/app/projects/${encodeURIComponent(projectId)}/open-points`}
          className="text-muted-foreground hover:text-foreground shrink-0 py-1 text-xs underline underline-offset-4 pointer-coarse:py-3.5"
          data-attr="page-open-points-all"
        >
          {t('openPoints.all')}
        </a>
      </div>
      <div>
        {state === 'loading' && (
          <div className="flex min-h-9 items-center px-4 pt-1 pb-2.5" aria-busy>
            <div className="bg-muted h-4 w-1/2 rounded-sm" />
          </div>
        )}
        {state === 'failed' && <p className="text-muted-foreground px-4 pb-3 text-sm">{t('openPoints.failed')}</p>}
        {points?.length === 0 && <p className="text-muted-foreground px-4 pb-3 text-sm">{t('openPoints.none')}</p>}
        {points && points.length > 0 && (
          <ul className="arrives list-none! pb-1.5 pl-0!">
            {points.slice(0, SHOWN).map(({ id, text, who, due }) => (
              <li key={id} className="flex min-h-9 items-center gap-2.5 px-4 py-1 text-sm">
                <CircleDot className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{text}</span>
                {who && <span className="text-muted-foreground shrink-0 text-xs">{who}</span>}
                {due && <span className={cn('shrink-0 text-xs tabular-nums', due < today ? 'text-warning font-medium' : 'text-muted-foreground')}>{t('openPoints.due', { date: formatCalendarDay(due, locale) })}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </NodeViewWrapper>
  )
}
