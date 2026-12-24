'use client'

import type { JSX } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useShowElement } from '../hooks/shown-element'

/** Whoever highlighted elements in the drawing, the person ends the highlight here with one press; the model stays as it is. */
export function HighlightInProgram({ projectId, projectKey }: { projectId: string; projectKey: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { clear } = useShowElement(projectId, projectKey)
  return (
    <div
      className="bg-popover text-popover-foreground rounded-surface flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2 text-sm shadow-sm"
      data-testid="highlight-in-program"
    >
      <span className="text-muted-foreground min-w-0 flex-1">{t('shown.shown')}</span>
      <Button type="button" variant="secondary" size="sm" title={t('shown.clear')} onClick={clear} data-attr="cad-highlight-clear">
        <X aria-hidden />
        {t('shown.end')}
      </Button>
    </div>
  )
}
