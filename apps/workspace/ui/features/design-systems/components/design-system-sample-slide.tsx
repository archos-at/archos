'use client'

import type { JSX } from 'react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { cn } from '@/lib/utils'
import { lookDrawing, pt, sheetScale } from '../lib/look-drawing'
import { SAMPLE_CHANGE, SAMPLE_SHEET } from './design-system-sample-page'
import { SampleFoot, SampleLogo } from './sample-logo'

const SLIDE_WIDTH = 720
const BAR_HEIGHT = 170
const TITLED = 'B'
const EXCAVATION = [
  ['A', 310],
  ['B', 220],
  ['C', 265],
] as const

/** A slide that makes one point, in this look and at the sizes a deck gets. */
export function DesignSystemSampleSlide({ design, logo = null, className }: { design: DesignJson; logo?: string | null; className?: string }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const look = lookDrawing(design)
  const { color, face, slide, bars, slideMargin, slideSide, slideBottom, title, finding, centred, logo: place } = look
  const { inset, height } = place.onSlide
  const top = logo !== null && place.edge === 'top' ? pt(inset + height + 10.8) : undefined
  return (
    <div
      aria-hidden
      data-testid="design-system-sample-slide"
      className={cn(SAMPLE_SHEET, 'aspect-video', className)}
      style={{ ...sheetScale(SLIDE_WIDTH), backgroundColor: color('paper') }}
    >
      <div
        className={cn('flex h-full flex-col', SAMPLE_CHANGE)}
        style={{ ...slideMargin, ...(top ? { paddingTop: `max(${slideMargin.paddingTop}, ${top})` } : {}), ...face('body'), ...slide('body'), color: color('text') }}
      >
        {logo ? <SampleLogo look={look} logo={logo} box={place.onSlide} side={slideSide} /> : null}
        <p
          className="text-balance"
          style={{ ...title, ...slide('title'), maxWidth: centred ? undefined : '78%' }}
        >
          {t('sample.slide.title')}
        </p>
        <div className="mt-auto flex items-end justify-between" style={{ marginBottom: pt(20) }}>
          <div>
            <p className="tabular-nums" style={{ ...face('heading'), ...finding.word, fontSize: pt(72), lineHeight: 1 }}>
              90 m³
            </p>
            <p style={{ color: color('muted'), marginTop: pt(8) }}>{t('sample.slide.figure')}</p>
          </div>
          <div className="flex items-end" style={{ gap: pt(14) }}>
            {EXCAVATION.map(([option, volume]) => (
              <div key={option} className="text-center tabular-nums" style={{ width: pt(58), color: color('muted'), ...slide('small'), fontSize: pt(13) }}>
                <p>{volume}</p>
                <div
                  style={{ height: pt((volume / 310) * BAR_HEIGHT), marginBlock: pt(5), backgroundColor: option === TITLED ? bars.mark : bars.rest }}
                  data-testid={option === TITLED ? 'sample-bar-mark' : 'sample-bar-rest'}
                />
                <p>{option}</p>
              </div>
            ))}
          </div>
        </div>
        <div style={{ ...slide('small'), color: color('faint') }}>
          <SampleFoot
            look={look}
            logo={logo}
            bottom={slideBottom - 18}
            side={slideSide}
            text={<span style={{ ...finding.word, color: color('ink') }}>{t('sample.slide.project')}</span>}
            number="4"
          />
        </div>
      </div>
    </div>
  )
}
