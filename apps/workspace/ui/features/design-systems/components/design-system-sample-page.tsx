'use client'

import type { CSSProperties, JSX } from 'react'
import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { isHex } from './design-system-sections'

const ROWS = ['living', 'kitchen', 'bedroom'] as const

/** A page drawn from the draft as it stands, so every pick shows before anything is saved. */
export function DesignSystemSamplePage({ design }: { design: DesignJson }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const color = (slot: string): string | undefined => {
    const value = (design.color[slot] as ColorSlot | undefined)?.value ?? ''
    return isHex(value) ? value : undefined
  }
  const face = (slot: string): CSSProperties => {
    const entry = (design.type as Record<string, FaceSlot>)[slot]
    return {
      fontFamily: `"${entry.family}", ${entry.officeFallback}, sans-serif`,
      fontWeight: entry.weight,
    }
  }
  const series = ((design.color.series ?? []) as ColorSlot[]).map((entry) =>
    isHex(entry.value) ? entry.value : undefined
  )
  const bars = [0.9, 0.55, 0.75].slice(0, Math.max(series.length, 1))
  return (
    <div
      aria-hidden
      data-testid="design-system-sample-page"
      className="aspect-[210/297] w-full overflow-hidden rounded-md p-[8%] text-[9px] leading-snug shadow-md"
      style={{ backgroundColor: color('paper'), color: color('text'), ...face('body') }}
    >
      <div
        className="flex items-baseline justify-between border-b pb-2"
        style={{ borderColor: color('line') }}
      >
        <span className="text-[10px]" style={{ ...face('heading'), color: color('ink') }}>
          {design.name}
        </span>
        <span style={{ color: color('faint') }}>{t('sample.date')}</span>
      </div>
      <h3
        className="mt-4 text-[17px] leading-tight"
        style={{ ...face('heading'), color: color('ink') }}
      >
        {t('sample.heading')}
      </h3>
      <p className="mt-1 text-[11px]" style={{ ...face('heading'), color: color('muted') }}>
        {t('sample.subheading')}
      </p>
      <p className="mt-3">{t('sample.body')}</p>
      <p
        className="mt-3 border-l-2 py-1 pl-2"
        style={{ borderColor: color('accent'), backgroundColor: color('accentSoft') }}
      >
        <span style={{ color: color('accent') }}>■ </span>
        {t('sample.finding')}
      </p>
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr style={{ backgroundColor: color('band'), color: color('ink') }}>
            <th
              className="border-b py-1 pl-1 text-left font-medium"
              style={{ borderColor: color('lineStrong') }}
            >
              {t('sample.room')}
            </th>
            <th
              className="border-b py-1 pr-1 text-right font-medium"
              style={{ borderColor: color('lineStrong') }}
            >
              {t('sample.area')}
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((room) => (
            <tr key={room} className="border-b" style={{ borderColor: color('line') }}>
              <td className="py-1 pl-1">{t(`sample.rows.${room}`)}</td>
              <td className="py-1 pr-1 text-right tabular-nums">{t(`sample.areas.${room}`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 flex h-12 items-end gap-2">
        {bars.map((height, index) => (
          <div
            key={index}
            className="flex-1 rounded-t-[1px]"
            style={{ height: `${height * 100}%`, backgroundColor: series[index % series.length] }}
          />
        ))}
      </div>
      <p className="mt-4 text-[8px]" style={{ color: color('faint') }}>
        {t('sample.footer')}
      </p>
    </div>
  )
}
