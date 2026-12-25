'use client'

import { useId, type JSX } from 'react'
import { ROW_HAIRLINE_LINE } from '@/components/ui/row-hairline'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionView } from '@/lib/project-decisions/view'
import { cn } from '@/lib/utils'
import type { LogFolder } from '../lib/log'
import { DecisionRow } from './decision-row'

export function FolderSection({
  projectId,
  section: { folder, entries },
  headed,
  onOpen,
}: {
  projectId: string
  section: LogFolder
  headed: boolean
  onOpen: (decision: DecisionView) => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const id = useId()
  const rows = entries.flatMap(({ decision, under }) => [{ decision, below: false }, ...under.map((one) => ({ decision: one, below: true }))])
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col" data-testid="decision-folder-section">
      <h2 id={id} className={headed ? 'text-section mb-1' : 'sr-only'}>
        {folder ?? t('noFolder')}
      </h2>
      <ul className="-mx-2.5 flex min-w-0 flex-col">
        {rows.map(({ decision, below }) => (
          <li key={decision.id} className={cn(ROW_HAIRLINE_LINE, '[--row-end:10px] [--row-text:40px]', below && 'pl-7')}>
            <DecisionRow projectId={projectId} decision={decision} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  )
}
