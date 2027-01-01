'use client'

import type { JSX } from 'react'
import { Focus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import type { CadProblem } from '../lib/client'

/** One press shows elements in the CAD program, and another shows them again; their colours end above the message field. */
export function HighlightButton({
  problem,
  note,
  onShow,
  dataAttr,
  state,
  label,
}: {
  problem: CadProblem | null
  note: string | null
  onShow: () => void
  dataAttr: string
  state?: string
  /** What the press shows, where it is not everything the card is about. */
  label?: string
}): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5" data-testid="cad-shown" data-state={state}>
      <Button type="button" variant="secondary" size="sm" className={WRAPPING_LABEL.sm} onClick={onShow} data-attr={dataAttr}>
        <Focus aria-hidden />
        {label ?? t('shown.show')}
      </Button>
      <p
        role="status"
        className={cn('text-meta text-muted-foreground min-w-0 tabular-nums empty:hidden', problem ? 'basis-full' : 'grow basis-24')}
      >
        {(problem || note) && <span className="animate-text-lands">{problem ? t(`problems.${problem}`) : (note ?? '')}</span>}
      </p>
    </div>
  )
}
