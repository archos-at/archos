'use client'

import type { JSX } from 'react'
import { Highlighter, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import { useShowElement } from '../hooks/shown-element'

/** Whoever highlighted elements in the drawing, the person ends the highlight here with one press; the model stays as it is. */
export function HighlightInProgram({ projectId, projectKey }: { projectId: string; projectKey: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { clear } = useShowElement(projectId, projectKey)
  return (
    <div
      className="bg-popover text-popover-foreground rounded-surface flex items-center gap-3 px-3.5 py-2 text-sm shadow-sm"
      data-testid="highlight-in-program"
    >
      <Highlighter className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <WholeOnOneLineOrNone className="text-muted-foreground min-w-0 flex-1">{t('shown.shown')}</WholeOnOneLineOrNone>
      <Button type="button" variant="secondary" size="sm" className="shrink-0" title={t('shown.clear')} onClick={clear} data-attr="cad-highlight-clear">
        <X aria-hidden />
        {t('shown.end')}
      </Button>
    </div>
  )
}

/** Its words whole on one line where they fit, and out of sight where they do not: never a cut word, never a second line. */
function WholeOnOneLineOrNone({ children, className }: { children: string; className: string }): JSX.Element {
  return (
    <span className={cn('block h-5 overflow-hidden leading-5', className)} data-testid="highlight-label">
      <LineMayBreakHere />
      <span className="inline-block whitespace-nowrap">{children}</span>
    </span>
  )
}

const LineMayBreakHere = (): JSX.Element => <span className="inline-block w-0" aria-hidden />
