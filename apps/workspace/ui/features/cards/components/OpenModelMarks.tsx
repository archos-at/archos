'use client'

import { useCallback, useEffect, useState, type JSX } from 'react'
import Link from 'next/link'
import { Box, ChevronDown, Focus, MessageSquareText, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { useMarkInProgram } from '@/features/bim'
import { reviewFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import {
  MAX_PROJECT_MARKS_PAGE,
  projectMarksHref,
  projectMarksResponseSchema,
  type ProjectMarksResponse,
  type ProjectMarkView,
} from '@/lib/annotations/project-types'
import { cn } from '@/lib/utils'

/** What colleagues left open on the model in the viewer; one press shows an entry's elements in the CAD program. */
export function OpenModelMarks({ projectId }: { projectId: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const found = useOpenMarks(projectId)
  const [open, setOpen] = useState(false)
  if (!found || found.marks.length === 0) return null
  const count = found.marks.length
  return (
    <section className="flex flex-col items-center gap-1" data-testid="open-model-marks">
      <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)} data-attr="cad-open-marks">
        <MessageSquareText className="text-warning" aria-hidden />
        {t('marks.open', { count, shown: found.nextCursor ? `${count}+` : String(count) })}
        <ChevronDown className={cn('transition-transform', open && 'rotate-180')} aria-hidden />
      </Button>
      {open && (
        <ul className="bg-sheet rounded-surface flex max-h-60 w-full flex-col overflow-y-auto p-1 shadow-sm">
          {found.marks.map((mark) => (
            <MarkLine key={mark.id} projectId={projectId} mark={mark} />
          ))}
        </ul>
      )}
    </section>
  )
}

function useOpenMarks(projectId: string): ProjectMarksResponse | null {
  const [held, setHeld] = useState<{ of: string; found: ProjectMarksResponse } | null>(null)
  const read = useCallback(
    async (signal: AbortSignal) => {
      const href = projectMarksHref(projectId, { anchor: 'view' }, { limit: MAX_PROJECT_MARKS_PAGE })
      const response = await fetch(href, { signal })
      if (response.ok) setHeld({ of: projectId, found: projectMarksResponseSchema.parse(await response.json()) })
    },
    [projectId]
  )
  useEffect(() => {
    const leaving = new AbortController()
    const look = (): void => {
      if (document.visibilityState === 'visible') read(leaving.signal).catch(() => undefined)
    }
    look()
    document.addEventListener('visibilitychange', look)
    window.addEventListener('focus', look)
    return () => {
      leaving.abort()
      document.removeEventListener('visibilitychange', look)
      window.removeEventListener('focus', look)
    }
  }, [read])
  return held?.of === projectId ? held.found : null
}

function MarkLine({ projectId, mark }: { projectId: string; mark: ProjectMarkView }): JSX.Element {
  const t = useTranslations(cadCopy)
  const here = useMarkInProgram(mark.documentId, mark)
  const Icon = here?.active ? X : Focus
  const note = here?.unread ? t('marks.missed') : here?.note
  const viewer = reviewFilesHref(projectId, { documentId: mark.documentId, annotationId: mark.id })
  const words = (
    <span className="min-w-0 flex-1">
      <span className="block text-sm [overflow-wrap:anywhere]">{mark.title || mark.body}</span>
      <span className="text-muted-foreground block truncate text-xs">{mark.createdByName}</span>
      <span role="status" className="block text-xs empty:hidden">
        {note}
      </span>
    </span>
  )
  const line = cn('hover:bg-sheet-hover rounded-control flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left', FOCUS_RING_INSET)
  return (
    <li className="flex items-center">
      {here ? (
        <>
          <button type="button" className={line} aria-pressed={here.active} title={here.label} onClick={here.press} data-attr="cad-open-mark-show">
            <Icon className="text-brand size-4 shrink-0" aria-hidden />
            {words}
          </button>
          <Button asChild variant="ghost" size="icon" data-attr="cad-open-mark-view">
            <Link href={viewer} aria-label={t('marks.view')} title={t('marks.view')}>
              <Box aria-hidden />
            </Link>
          </Button>
        </>
      ) : (
        <Link href={viewer} className={line} title={t('marks.view')} data-attr="cad-open-mark-view">
          <Box className="text-muted-foreground size-4 shrink-0" aria-hidden />
          {words}
        </Link>
      )}
    </li>
  )
}
