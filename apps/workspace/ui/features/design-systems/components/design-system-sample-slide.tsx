'use client'

import type { JSX } from 'react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { cn } from '@/lib/utils'
import { lookDrawing, pt, sheetScale } from '../lib/look-drawing'
import { SAMPLE_SHEET } from './design-system-sample-page'

const SLIDE_WIDTH = 720
const BAR_HEIGHT = 170
const EXCAVATION = [
  ['A', 310],
  ['B', 220],
  ['C', 265],
] as const

/** A slide that makes one point, in this look and at the sizes a deck gets. */
export function DesignSystemSampleSlide({ design, className }: { design: DesignJson; className?: string }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const look = lookDrawing(design)
  const { color, face, slide, series, slideMargin, title, corner } = look
  return (
    <div
      aria-hidden
      data-testid="design-system-sample-slide"
      className={cn(SAMPLE_SHEET, 'aspect-video', className)}
      style={{ ...sheetScale(SLIDE_WIDTH), backgroundColor: color('paper') }}
    >
      <div
        className="flex h-full flex-col transition-colors duration-quick motion-reduce:transition-none"
        style={{ ...slideMargin, ...face('body'), ...slide('body'), color: color('text') }}
      >
        <p className="text-balance" style={{ ...title, ...slide('title'), maxWidth: '80%' }}>
          {t('sample.slide.title')}
        </p>
        <div className="mt-auto flex items-end justify-between">
          <div>
            <p className="tabular-nums" style={{ ...face('heading'), fontSize: pt(72), lineHeight: 1, color: color('accent') }}>
              90 m³
            </p>
            <p style={{ color: color('muted'), marginTop: pt(8) }}>{t('sample.slide.figure')}</p>
          </div>
          <div className="flex items-end" style={{ gap: pt(14) }}>
            {EXCAVATION.map(([option, volume], index) => (
              <div key={option} className="text-center tabular-nums" style={{ width: pt(58), color: color('muted'), ...slide('small'), fontSize: pt(13) }}>
                <p>{volume}</p>
                <div
                  style={{ height: pt((volume / 310) * BAR_HEIGHT), marginBlock: pt(5), backgroundColor: series[index % Math.max(series.length, 1)], borderRadius: `${corner} ${corner} 0 0` }}
                />
                <p>{option}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="flex justify-between" style={{ marginTop: pt(24), ...slide('small'), color: color('faint') }}>
          <span>{look.name}</span>
          <span>4</span>
        </div>
      </div>
    </div>
  )
}
