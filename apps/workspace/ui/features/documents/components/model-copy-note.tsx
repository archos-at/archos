'use client'

import type { JSX } from 'react'
import { useCopyStanding } from '@/features/cad'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { ModelCopy } from '@/lib/documents/model-copy'
import { CLAUSE_JOIN } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Tells the file that follows an open model from one of the same name that somebody put there. */
export function ModelCopyNote({ copy, className }: { copy: ModelCopy; className?: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { version, stopped } = useCopyStanding()(copy.standing)
  return (
    <p role="note" className={cn('text-meta text-muted-foreground text-pretty [overflow-wrap:anywhere]', className)} data-testid="model-copy-note">
      {[version, stopped ?? t('sharing.origin')].join(CLAUSE_JOIN)}
    </p>
  )
}
