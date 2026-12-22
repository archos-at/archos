'use client'

import type { JSX } from 'react'
import { Focus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import { useShowElement, useShownStore } from '../hooks/shown-element'

/** One press shows every element of the change in the CAD program; while it does, the same press ends it. */
export function ShowInModel({
  projectId,
  changeId,
  guids,
}: {
  projectId: string
  changeId: string
  guids: readonly string[]
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { key, state, problem } = useShownStore()
  const { show, clear } = useShowElement(projectId)
  const mine = key?.startsWith(`${changeId}:`) ?? false
  const failed = mine && state === 'failed'
  const active = mine && !failed
  const Icon = active ? X : Focus
  if (guids.length === 0) return null
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5"
      data-testid="cad-shown"
      data-state={mine ? state : 'rest'}
    >
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => (active ? clear() : show({ key: `${changeId}:all`, guids }))}
        title={active ? t('shown.clear') : undefined}
        data-attr={active ? 'cad-highlight-clear' : 'cad-change-show-all'}
      >
        <Icon aria-hidden />
        {t(active ? 'shown.end' : 'shown.show')}
      </Button>
      <p
        role="status"
        className={cn(
          'text-meta text-muted-foreground min-w-0 empty:hidden',
          failed ? 'basis-full' : 'flex-1'
        )}
      >
        {failed ? t(`problems.${problem ?? 'internal'}`) : active ? t(`shown.${state}`) : null}
      </p>
    </div>
  )
}
