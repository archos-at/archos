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
import type { CheckScale } from './room-card'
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

export interface ScaleTool {
  inHand: string | null
  arm: (tool: 'measure') => void
}

export function scaleCheck(calibration: ReviewCalibration, tool: ScaleTool | null): CheckScale {
  if (!tool) return null
  return () => {
    if (tool.inHand !== 'measure') tool.arm('measure')
    calibration.setOpen(true)
  }
}

/** The plan's one line while a room's area is shown and its scale is in doubt, or the page has no scale at all. */
export function RoomsScaleLine({
  rooms,
  page,
  calibration,
  tool,
}: {
  rooms: PlanRooms
  page: number
  calibration: ReviewCalibration
  /** Null where Messen is not offered (a phone): the line then only says what it found. */
  tool: ScaleTool | null
}): JSX.Element | null {
  const files = useTranslations(filesCopy)
  const shownPage = rooms.selected?.page ?? page
  const doubt = rooms.doubtOn(shownPage)
  const asked = rooms.valueShown || (doubt.kind === 'none' && rooms.selected !== null)
  if (!asked || !inDoubt(doubt) || !(calibration.shown || calibration.loading)) return null
  const set = tool
    ? (at: number) => {
        if (tool.inHand !== 'measure') tool.arm('measure')
        calibration.beginSetting(at)
      }
    : null
  return (
    <FloatingToolbar className="pointer-events-auto" data-testid="plan-rooms-scale-line">
      <ScaleControl
        calibration={calibration}
        page={shownPage}
        label={files('review.measure.checkScale')}
        lead={<ScaleSuggestion doubt={doubt} />}
        onSet={set}
      />
    </FloatingToolbar>
  )
}
