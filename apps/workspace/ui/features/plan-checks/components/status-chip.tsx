'use client'

import type { JSX } from 'react'
import { CircleCheck, CircleDashed, CircleSlash, LoaderCircle } from 'lucide-react'
import { Chip } from '@/components/ui/chip'
import { useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import type { PlanCheckStatus } from '@/lib/plan-checks/wire'

const GLYPH = { planned: CircleDashed, running: LoaderCircle, done: CircleCheck, cancelled: CircleSlash } as const
const TONE = { planned: 'muted', running: 'muted', done: 'success', cancelled: 'muted' } as const

/** The status in words with its glyph; colour only where it is a verdict (done). */
export function StatusChip({ status }: { status: PlanCheckStatus }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const Glyph = GLYPH[status]
  return (
    <Chip variant={TONE[status]} data-testid="plan-check-status" data-status={status}>
      <Glyph className={status === 'running' ? 'animate-spin motion-reduce:animate-none' : undefined} aria-hidden />
      {t(`status.${status}`)}
    </Chip>
  )
}
