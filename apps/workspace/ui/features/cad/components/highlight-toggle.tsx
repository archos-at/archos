'use client'

import type { JSX } from 'react'
import { Focus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import type { CadProblem } from '../lib/client'

/** One press shows elements in the CAD program; while they show, the same button ends it. */
export function HighlightToggle({
  active,
  problem,
  note,
  onToggle,
  dataAttr,
  state,
  label,
}: {
  active: boolean
  problem: CadProblem | null
  note: string | null
  onToggle: () => void
  dataAttr: string
  state?: string
  label?: string
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const Icon = active ? X : Focus
  const press = active ? { attr: 'cad-highlight-clear' } : { attr: dataAttr }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5" data-testid="cad-shown" data-state={state}>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className={WRAPPING_LABEL.sm}
        onClick={onToggle}
        title={active ? t('shown.clear') : undefined}
        data-attr={press.attr}
      >
        <Icon aria-hidden />
        {active ? t('shown.end') : (label ?? t('shown.show'))}
      </Button>
      <p
        role="status"
        className={cn('text-meta text-muted-foreground min-w-0 tabular-nums empty:hidden', problem ? 'basis-full' : 'grow basis-24')}
      >
        {problem ? t(`problems.${problem}`) : note}
      </p>
    </div>
  )
}
