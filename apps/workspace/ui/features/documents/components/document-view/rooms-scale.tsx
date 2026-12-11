'use client'

import type { JSX } from 'react'
import { FloatingToolbar } from '@/components/ui/floating-toolbar'
import { useLocale, useTranslations } from '@/i18n'
import { documentRoomsCopy } from '@/i18n/namespaces/document-rooms'
import { filesCopy } from '@/i18n/namespaces/files'
import type { ReviewCalibration } from '../../hooks/use-review-calibration'
import { inDoubt, type ScaleDoubt } from '../../lib/plan-rooms'
import { formatScaleRatio } from '../../lib/tape-format'
import { ScaleControl } from '../review/measure/scale-control'
import type { PlanRooms } from './use-plan-rooms'

/** What the room stamps say about the scale, said inside „Maßstab prüfen“. */
export function ScaleSuggestion({ doubt }: { doubt: ScaleDoubt }): JSX.Element | null {
  const t = useTranslations(documentRoomsCopy)
  const { locale } = useLocale()
  const ratio = (value: number) => formatScaleRatio(Math.round(value * 10) / 10, locale)
  const said =
    doubt.kind === 'stamps'
      ? t('scale.stamps', { printed: ratio(doubt.printed), ratio: ratio(doubt.ratio) })
      : doubt.kind === 'none'
        ? t('scale.none')
        : doubt.kind === 'unchecked'
          ? t('scale.unchecked', { printed: ratio(doubt.printed) })
          : null
  if (!said) return null
  return (
    <p className="text-meta text-foreground text-pretty tabular-nums" data-testid="scale-suggestion" data-kind={doubt.kind}>
      {said}
    </p>
  )
}

/** The plan's one line while a room's area is shown and its scale is in doubt. */
export function RoomsScaleLine({
  rooms,
  page,
  calibration,
}: {
  rooms: PlanRooms
  page: number
  calibration: ReviewCalibration
}): JSX.Element | null {
  const files = useTranslations(filesCopy)
  const shownPage = rooms.selected?.page ?? page
  const doubt = rooms.doubtOn(shownPage)
  if (!rooms.valueShown || !inDoubt(doubt) || !(calibration.shown || calibration.loading)) return null
  return (
    <FloatingToolbar className="pointer-events-auto" data-testid="plan-rooms-scale-line">
      <ScaleControl
        calibration={calibration}
        page={shownPage}
        label={files('review.measure.checkScale')}
        lead={<ScaleSuggestion doubt={doubt} />}
      />
    </FloatingToolbar>
  )
}
