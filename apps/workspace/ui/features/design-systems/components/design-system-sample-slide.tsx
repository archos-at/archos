'use client'

import type { CSSProperties, JSX } from 'react'
import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { isHex } from './design-system-sections'

/** A slide drawn from the draft, beside the page: a title, a key figure and the chart colours at presentation size. */
export function DesignSystemSampleSlide({ design }: { design: DesignJson }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const hex = (slot: ColorSlot | undefined): string | undefined =>
    slot && isHex(slot.value) ? slot.value : undefined
  const color = (slot: string) => hex(design.color[slot] as ColorSlot | undefined)
  const face = (slot: string): CSSProperties => {
    const entry = (design.type as Record<string, FaceSlot>)[slot]
    return {
      fontFamily: `"${entry.family}", ${entry.officeFallback}, sans-serif`,
      fontWeight: entry.weight,
    }
  }
  const series = (design.color.series ?? []) as ColorSlot[]
  return (
    <div
      aria-hidden
      data-testid="design-system-sample-slide"
      className="flex aspect-video w-full flex-col justify-between overflow-hidden rounded-md p-[7%] text-[8px] leading-snug shadow-md"
      style={{ backgroundColor: color('paper'), color: color('text'), ...face('body') }}
    >
      <p className="text-[13px] leading-tight" style={{ ...face('heading'), color: color('ink') }}>
        {t('sample.subheading')}
      </p>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[18px] leading-none tabular-nums" style={{ ...face('heading'), color: color('accent') }}>
            {t('sample.areas.living')}
          </p>
          <p className="mt-1" style={{ color: color('muted') }}>
            {t('sample.rows.living')}
          </p>
        </div>
        <div className="flex h-8 items-end gap-1">
          {series.map((entry, index) => (
            <span
              key={index}
              className="w-2.5"
              style={{ height: `${100 - index * 15}%`, backgroundColor: hex(entry) }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
