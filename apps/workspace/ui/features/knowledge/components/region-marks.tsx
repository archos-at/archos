'use client'

import type { CSSProperties, FC } from 'react'
import { PlaceDot } from '@/components/ui/place-dot'
import type { PageRegion } from '@/shared/page-region'

/** A region with the number its line in a list carries. */
export type NumberedPageRegion = PageRegion & { number?: number; quiet?: boolean }

export interface RegionMarksProps {
  regions: readonly NumberedPageRegion[]
  color?: string
  ping?: number
}

const insideSheet = (share: number): string => `clamp(10px, ${share * 100}%, calc(100% - 10px))`

export const RegionMarks: FC<RegionMarksProps> = ({ regions, color, ping = 0 }) => (
  <>
    {regions.map((region, index) => {
      const [x0, y0, x1, y1] = region.box
      return (
        <span
          key={`${ping}-${index}`}
          data-testid="region-mark"
          className="pointer-events-none absolute"
          style={
            {
              left: `${x0 * 100}%`,
              top: `${y0 * 100}%`,
              width: `${(x1 - x0) * 100}%`,
              height: `${(y1 - y0) * 100}%`,
              ...(color ? { ['--passage-tint' as string]: color } : {}),
            } as CSSProperties
          }
        >
          <span
            aria-hidden
            className={
              region.number === undefined
                ? 'passage-highlight region-highlight animate-passage-ping motion-reduce:animate-none absolute inset-0'
                : 'border-paper-ink rounded-inline absolute -inset-0.5 border opacity-50'
            }
          />
          {region.label && (
            <span className="region-label absolute bottom-full left-0 mb-1 max-w-full truncate rounded-sm bg-card px-1.5 py-0.5 text-xs font-medium text-foreground shadow-sm">
              {region.label}
            </span>
          )}
        </span>
      )
    })}
    {regions.map(({ box: [x0, y0, x1], number, quiet }) =>
      number === undefined ? null : (
        <PlaceDot
          key={`number-${number}`}
          mark={number}
          onPlan
          quiet={quiet}
          className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 text-[10px]"
          style={{ left: insideSheet((x0 + x1) / 2), top: `max(10px, calc(${y0 * 100}% - 12px))` }}
        />
      )
    )}
  </>
)
