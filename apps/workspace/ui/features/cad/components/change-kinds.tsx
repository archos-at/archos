'use client'

import { useMemo, type JSX } from 'react'
import { Shapes } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeRow } from '@/lib/cad/wire'
import { useElementWords } from '../hooks/use-element-words'
import { keptTogether } from '../lib/values'
import { kindsOf } from '../lib/change-table'

/** What the elements of an offer are, from the model and not from the sentence above it: by library part, or by type where there is none. */
export function ChangeKinds({ rows }: { rows: readonly CadChangeRow[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const kinds = useMemo(() => kindsOf(rows), [rows])
  if (kinds.length < 2 && !kinds.some(({ part }) => part)) return null
  return (
    <FactLine icon={Shapes} tone="default" className="text-sm tabular-nums" testId="cad-kinds">
      {keptTogether(t('change.kinds', { kinds: words.byKind(rows) }))}
    </FactLine>
  )
}
