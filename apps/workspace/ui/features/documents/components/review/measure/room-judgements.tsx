'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import { formatProvisional, formatRounded } from '../../../lib/tape-format'

/** The calls a room's reading made that the drawing does not settle, each with the area had it gone the other way. */
export function RoomJudgements({
  reading,
  className,
}: {
  reading: Pick<TapeMeasurement, 'value' | 'low' | 'high' | 'unit' | 'judgements'>
  className?: string
}): JSX.Element | null {
  const t = useTranslations(sheetReviewCopy)
  const { locale } = useLocale()
  const judgements = reading.judgements ?? []
  if (judgements.length === 0) return null
  const areaOf = (value: number) => formatRounded({ unit: reading.unit, value, low: value - (reading.value - reading.low), high: value + (reading.high - reading.value) }, locale)
  return (
    <div className={cn('min-w-0', className)} data-testid="sheet-room-judgements">
      <p className="text-meta text-muted-foreground">{t('room.judgements.title')}</p>
      <ul className="mt-1 space-y-1">
        {judgements.map((judgement) => {
          const width = judgement.widestM === null ? '' : formatProvisional(judgement.widestM, 'm', locale)
          const said = t(`room.judgements.${judgement.kind}`, { count: judgement.count, width })
          const otherwise = judgement.otherwise === null ? null : t(`room.judgements.${judgement.kind}Otherwise`, { count: judgement.count, area: areaOf(judgement.otherwise) })
          return (
            <li key={judgement.kind} className="text-meta text-foreground" data-testid="sheet-room-judgement" data-kind={judgement.kind}>
              {said}
              {otherwise && <span className="text-muted-foreground tabular-nums">{` · ${otherwise}`}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
