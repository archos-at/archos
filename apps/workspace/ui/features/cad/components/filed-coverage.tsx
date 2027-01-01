'use client'

import type { JSX } from 'react'
import { AlertTriangle, Box } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadFiledView } from '@/lib/cad/wire'
import { useElementWords } from '../hooks/use-element-words'
import { coverageLines } from '../lib/coverage'

const LINES = 3

/** How much of the model is in the filed IFC: what is missing first, else its largest parts. */
export function FiledCoverage({
  coverage,
}: Pick<CadFiledView, 'coverage'>): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const lines = coverageLines(coverage ?? [])
  if (lines.length === 0) return null
  const short = lines.filter(({ inModel, inFile }) => inFile < inModel)
  const more = short.length - LINES
  return (
    <div className="flex flex-col gap-1 py-1 tabular-nums" data-testid="cad-filed-coverage">
      {(short.length > 0 ? short : lines).slice(0, LINES).map(({ type, inModel, inFile }) => (
        <FactLine
          key={type ?? ''}
          icon={short.length > 0 ? AlertTriangle : Box}
          tone={short.length > 0 ? 'warning' : 'muted'}
        >
          {words.part(type, inFile, inModel)}
        </FactLine>
      ))}
      {more > 0 && (
        <p className="text-muted-foreground text-xs">{t('work.moreMissing', { count: more })}</p>
      )}
    </div>
  )
}
