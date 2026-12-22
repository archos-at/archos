'use client'

import type { JSX } from 'react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { useLocale, useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { cn } from '@/lib/utils'
import { lookDrawing, pt, sheetScale } from '../lib/look-drawing'
import { SAMPLE_SHEET } from './design-system-sample-page'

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
  const { color, face, print, title, tables } = lookDrawing(design)
  const area = new Intl.NumberFormat(locale, { minimumFractionDigits: 1 })
  const cell = 'flex items-center justify-between tabular-nums'
  const rule = (slot: string) => `${pt(0.75)} solid ${color(slot)}`
  const inset = { paddingInline: pt(8) }
  const grid = tables === 'grid' ? { borderInline: rule('line') } : {}
  const between = (index: number) =>
    tables === 'bands' ? { backgroundColor: index % 2 === 0 ? color('band') : undefined } : { ...grid, borderTop: index > 0 ? rule('line') : undefined }
  const column = 'flex items-center justify-end self-stretch'
  const divided = tables === 'grid' ? { borderLeft: rule('line'), minWidth: pt(76) } : {}
  return (
    <div
      aria-hidden
      data-testid="design-system-sample-table"
      className={cn(SAMPLE_SHEET, className)}
      style={{ ...sheetScale(TABLE_WIDTH), backgroundColor: color('paper') }}
    >
      <div
        className="flex h-full flex-col transition-colors duration-quick motion-reduce:transition-none"
        style={{ padding: pt(28), ...face('body'), ...print('body'), color: color('text') }}
      >
        <p style={{ ...title, ...print('heading'), marginBottom: pt(12) }}>{t('sample.table.title')}</p>
        <div className="flex flex-1 flex-col">
          <div
            className={cn(cell, 'flex-1')}
            style={{ ...inset, color: color('ink'), backgroundColor: tables === 'bands' ? undefined : color('band'), ...(tables === 'grid' ? { ...grid, borderTop: rule('line') } : {}), borderBottom: rule('lineStrong') }}
          >
            <span>{t('sample.table.use')}</span>
            <span className={column} style={divided}>m²</span>
          </div>
          {AREAS.map(([room, value], index) => (
            <div key={room} className={cn(cell, 'flex-1')} style={{ ...inset, ...between(index) }}>
              <span>{t(`sample.table.${room}`)}</span>
              <span className={column} style={divided}>{area.format(value)}</span>
            </div>
          ))}
          <div className={cn(cell, 'flex-1')} style={{ ...inset, ...(tables === 'grid' ? { ...grid, borderBottom: rule('line') } : {}), borderTop: rule('ink'), color: color('ink'), ...face('heading') }}>
            <span>{t('sample.table.total')}</span>
            <span className={column} style={divided}>{area.format(TOTAL)}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
