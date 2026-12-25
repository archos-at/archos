'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { decisionsHref } from '@/lib/project-decisions/href'
import { cn } from '@/lib/utils'

/** What is undecided stands in two lists. Whoever looks into one finds the other. */
export function UndecidedLine({ projectId, questions, unconfirmed }: { projectId: string; questions: number; unconfirmed: number }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const parts = [questions > 0 && t('undecided.questions', { count: questions }), unconfirmed > 0 && t('undecided.unconfirmed', { count: unconfirmed })].filter((part) => part !== false)
  return (
    <Link href={decisionsHref(projectId)} className={cn('text-muted-foreground hover:text-foreground flex min-h-8 items-center gap-1 self-start rounded-control text-sm pointer-coarse:min-h-11', FOCUS_RING)} data-attr="open-points-undecided" data-testid="open-points-undecided">
      {t('undecided.there', { parts: parts.join(', ') })}
      <ChevronRight className="size-4" aria-hidden />
    </Link>
  )
}
