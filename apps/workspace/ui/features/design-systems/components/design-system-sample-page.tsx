'use client'

import type { JSX } from 'react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { useLocale, useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { cn } from '@/lib/utils'
import { lookDrawing, pt, sheetScale } from '../lib/look-drawing'
import { SampleFloorPlan } from './sample-floor-plan'
import { SampleFoot, SampleLogo } from './sample-logo'
import { SampleSchedule } from './sample-schedule'

const FIGURES = [
  ['area', 148],
  ['rooms', 4],
  ['floors', 2],
] as const
const AREAS = [
  ['living', 61],
  ['bedrooms', 54],
  ['ancillary', 33],
] as const

export const SAMPLE_SHEET = 'relative block w-full overflow-hidden rounded-[2px] shadow-sm [container-type:inline-size]'
export const SAMPLE_CHANGE = 'transition-colors duration-quick motion-reduce:transition-none'

/** A page of a preliminary design in this look, composed and measured as a file is. */
export function DesignSystemSamplePage({ design, logo = null, className }: {
  design: DesignJson
  /** Where the look's logo can be loaded from. */
  logo?: string | null
  className?: string
}): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const { locale } = useLocale()
  const look = lookDrawing(design)
  const { color, face, print, page, title, figure: figureStyle, corner, finding, figureBand } = look
  const decimals = (digits: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: digits })
  const area = decimals(1)
  const metres = decimals(2)
  return (
    <div
      aria-hidden
      data-testid="design-system-sample-page"
      className={cn(SAMPLE_SHEET, className)}
      style={{ ...sheetScale(page.width), aspectRatio: `${page.width} / ${page.height}`, backgroundColor: color('paper') }}
    >
      <div
        className={cn('flex h-full flex-col', SAMPLE_CHANGE)}
        style={{ ...page.margin, ...face('body'), ...print('body'), color: color('text') }}
      >
        <SampleLogo look={look} logo={logo} box={look.logo.onPage} side={page.side} />
        <p className="text-balance" style={{ ...title, ...print('title') }}>
          {t('sample.heading')}
        </p>
        <p style={{ ...print('small'), color: color('faint'), textAlign: title.textAlign, marginTop: pt(8) }}>{t('sample.subheading')}</p>
        <div
          className="grid grid-cols-3"
          data-figures={figureBand ? 'band' : 'plain'}
          style={{
            marginTop: pt(22),
            gap: pt(12),
            ...(figureBand ? { padding: `${pt(15)} ${pt(14)}`, backgroundColor: color('band'), borderRadius: corner } : { paddingBlock: pt(4) }),
          }}
        >
          {FIGURES.map(([figure, value]) => (
            <div key={figure}>
              <p className="tabular-nums" style={{ ...figureStyle, ...print('figure'), ...(figureBand ? {} : { fontSize: pt(30) }) }}>
                {value}
                {figure === 'area' ? ' m²' : ''}
              </p>
              <p style={{ ...print('small'), color: color('muted'), marginTop: pt(3) }}>{t(`sample.figures.${figure}`)}</p>
            </div>
          ))}
        </div>
        <p style={{ ...finding.ground, marginTop: pt(12), padding: `${pt(7)} ${pt(14)}`, borderRadius: corner }}>
          <span style={{ ...face('heading'), ...finding.word }}>{t('sample.findingWord')}</span>
          {'  '}
          {t('sample.finding')}
        </p>
        <p className="text-pretty" style={{ marginTop: pt(16) }}>{t('sample.body')}</p>
        <p style={{ ...title, ...print('heading'), textAlign: undefined, marginTop: pt(22), marginBottom: pt(8) }}>{t('sample.table.title')}</p>
        <SampleSchedule
          look={look}
          rowHeight={24}
          rows={[
            [t('sample.table.use'), 'm²'],
            ...AREAS.map(([room, value]) => [t(`sample.table.${room}`), area.format(value)] as const),
            [t('sample.table.total'), area.format(148)],
          ]}
        />
        <div className="min-h-0 flex-1" style={{ marginTop: pt(24) }}>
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
      </div>
      <div style={{ ...face('body'), ...print('footer'), color: color('faint') }}>
        <SampleFoot look={look} logo={logo} bottom={look.pageFoot} side={page.side} text={<span>{t('sample.source')}</span>} number="1 / 12" />
      </div>
    </div>
  )
}
