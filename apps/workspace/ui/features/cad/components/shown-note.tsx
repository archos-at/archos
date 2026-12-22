'use client'

import type { JSX } from 'react'
import { CircleAlert, Focus, SearchX, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import { useShowElement, useShownStore } from '../hooks/shown-element'

/** What the CAD program made of the last press, for the list that owns `keys`. */
export function ShownNote({
  projectId,
  owns,
  className,
}: {
  projectId: string
  owns: (key: string) => boolean
  className?: string
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { key, state, problem } = useShownStore()
  const { clear } = useShowElement(projectId)
  if (key === null || !owns(key)) return null
  const Icon = state === 'missing' ? SearchX : state === 'failed' ? CircleAlert : Focus
  const quiet = state === 'showing' || state === 'shown'
  return (
    <div
      className={cn('flex min-h-8 items-center gap-1.5', className)}
      data-testid="cad-shown"
      data-state={state}
    >
      <Icon
        className={cn('size-3.5 shrink-0', quiet ? 'text-muted-foreground' : 'text-warning')}
        aria-hidden
      />
      <p role="status" className="text-meta text-muted-foreground min-w-0 flex-1">
        {state === 'failed' && problem
          ? t(`problems.${problem}`)
          : t(`shown.${state === 'failed' ? 'missing' : state}`)}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-muted-foreground -mr-1.5 size-8 shrink-0"
        onClick={clear}
        aria-label={t('shown.clear')}
        title={t('shown.clear')}
        data-attr="cad-highlight-clear"
      >
        <X className="size-3.5" aria-hidden />
      </Button>
    </div>
  )
}
