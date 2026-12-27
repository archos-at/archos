'use client'

import type { JSX } from 'react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { useLocale, useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { cn } from '@/lib/utils'
import { lookDrawing, pt, sheetScale } from '../lib/look-drawing'
import { SAMPLE_CHANGE, SAMPLE_SHEET } from './design-system-sample-page'
import { SampleSchedule } from './sample-schedule'

const TABLE_WIDTH = 380
const AREAS = [
  ['living', 42.6],
  ['kitchen', 18.4],
  ['bedrooms', 54],
  ['ancillary', 33],
] as const
const TOTAL = AREAS.reduce((sum, [, area]) => sum + area, 0)

/** A schedule of areas as a workbook in this look shows it. */
export function DesignSystemSampleTable({ design, className }: { design: DesignJson; className?: string }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const { locale } = useLocale()
  const look = lookDrawing(design)
  const { color, face, print, title } = look
  const area = new Intl.NumberFormat(locale, { minimumFractionDigits: 1 })
  return (
    <div
      aria-hidden
      data-testid="design-system-sample-table"
      className={cn(SAMPLE_SHEET, className)}
      style={{ ...sheetScale(TABLE_WIDTH), backgroundColor: color('paper') }}
    >
      <div
        className={cn('flex h-full flex-col', SAMPLE_CHANGE)}
        style={{ padding: pt(28), ...face('body'), ...print('body'), color: color('text') }}
      >
        <p style={{ ...title, ...print('heading'), marginBottom: pt(12) }}>{t('sample.table.title')}</p>
        <SampleSchedule
          look={look}
          className="flex flex-1 flex-col *:flex-1"
          rows={[
            [t('sample.table.use'), 'm²'],
            ...AREAS.map(([room, value]) => [t(`sample.table.${room}`), area.format(value)] as const),
            [t('sample.table.total'), area.format(TOTAL)],
          ]}
        />
      </div>
    </div>
  )
}
