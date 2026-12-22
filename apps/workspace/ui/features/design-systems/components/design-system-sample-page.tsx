'use client'

import type { JSX } from 'react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { useLocale, useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { cn } from '@/lib/utils'
import { lookDrawing, pt, sheetScale } from '../lib/look-drawing'
import { SampleFloorPlan } from './sample-floor-plan'

const FIGURES = [
  ['area', 148],
  ['rooms', 4],
  ['floors', 2],
] as const

export const SAMPLE_SHEET = 'block w-full overflow-hidden rounded-[2px] shadow-sm [container-type:inline-size]'

/** A page of a preliminary design in this look, at the sizes and margins a file gets. */
export function DesignSystemSamplePage({ design, className }: { design: DesignJson; className?: string }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const { locale } = useLocale()
  const look = lookDrawing(design)
  const { color, face, print, page, title, figure: figureStyle, corner } = look
  const metres = new Intl.NumberFormat(locale, { minimumFractionDigits: 2 })
  return (
    <div
      aria-hidden
      data-testid="design-system-sample-page"
      className={cn(SAMPLE_SHEET, className)}
      style={{ ...sheetScale(page.width), aspectRatio: `${page.width} / ${page.height}`, backgroundColor: color('paper') }}
    >
      <div
        className="flex h-full flex-col transition-colors duration-quick motion-reduce:transition-none"
        style={{ ...page.margin, ...face('body'), ...print('body'), color: color('text') }}
      >
        <div className="flex items-baseline justify-between" style={print('small')}>
          <span style={{ ...face('heading'), ...print('heading'), color: color('ink') }}>{look.name}</span>
          <span style={{ color: color('faint') }}>{t('sample.date')}</span>
        </div>
        <p
          className="text-balance"
          style={{ ...title, ...print('title'), marginTop: pt(44), maxWidth: '78%' }}
        >
          {t('sample.heading')}
        </p>
        <p style={{ ...print('subheading'), color: color('muted'), marginTop: pt(7) }}>{t('sample.subheading')}</p>
        <div style={{ marginTop: pt(26) }}>
          <SampleFloorPlan
            look={look}
            metres={(value) => metres.format(value)}
            rooms={{
              living: t('sample.rooms.living'),
              kitchen: t('sample.rooms.kitchen'),
              bedroom: t('sample.rooms.bedroom'),
              terrace: t('sample.rooms.terrace'),
            }}
          />
        </div>
        <div className="grid grid-cols-3" style={{ marginTop: pt(26), borderTop: `${pt(0.75)} solid ${color('line')}`, paddingTop: pt(10) }}>
          {FIGURES.map(([figure, value]) => (
            <div key={figure}>
              <p className="tabular-nums" style={{ ...figureStyle, ...print('figure') }}>
                {value}
                {figure === 'area' ? ' m²' : ''}
              </p>
              <p style={{ ...print('small'), color: color('muted'), marginTop: pt(3) }}>{t(`sample.figures.${figure}`)}</p>
            </div>
          ))}
        </div>
        <p style={{ marginTop: pt(24) }}>{t('sample.body')}</p>
        <p style={{ marginTop: pt(16), padding: `${pt(8)} ${pt(10)}`, backgroundColor: color('accentSoft'), borderRadius: corner }}>
          <span style={{ color: color('accent') }}>■</span> {t('sample.finding')}
        </p>
        <div className="mt-auto flex justify-between" style={{ ...print('footer'), color: color('faint') }}>
          <span>{t('sample.source')}</span>
          <span className="tabular-nums">1 / 12</span>
        </div>
      </div>
    </div>
  )
}
