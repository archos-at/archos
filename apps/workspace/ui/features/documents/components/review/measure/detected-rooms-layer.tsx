'use client'

import type { JSX } from 'react'
import { MeasureLine } from '@/components/ui/measure-mark'
import { measureLabelClass } from '@/components/ui/measure-mark-recipe'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { TapeRooms } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import type { PageSize } from '../../../hooks/use-sheet-tape'
import { roomName } from '../../../lib/detected-rooms'
import { formatRounded } from '../../../lib/tape-format'

export function DetectedRoomsLayer({
  found,
  size,
  selected,
  onSelect,
}: {
  found: TapeRooms
  size: PageSize
  selected: number | null
  onSelect: (index: number) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const unnamed = (number: number) => t('review.measure.rooms.unnamed', { number })
  const used = (use: string, number: number) => `${t(`review.measure.rooms.use.${use}` as 'review.measure.rooms.use.living')} ${number}`
  return (
    <>
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible"
        data-testid="detected-rooms"
        data-count={found.rooms.length}
      >
        {found.rooms.map((room, index) => (
          <MeasureLine
            key={index}
            points={room.points.map(([x, y]) => [x * size.width, y * size.height] as const)}
            closed
            placing={!room.measurement}
            surface="paper"
            className={cn('transition-opacity', selected !== null && selected !== index && 'opacity-40')}
            data-selected={selected === index || undefined}
          />
        ))}
      </svg>
      {found.rooms.map((room, index) => (
        <button
          key={index}
          type="button"
          tabIndex={-1}
          aria-hidden
          data-testid="detected-room-label"
          className={cn(
            measureLabelClass('paper', !room.measurement),
            'pointer-events-auto absolute z-30 -translate-x-1/2 -translate-y-1/2 cursor-pointer text-center leading-tight',
            selected === index && 'ring-foreground ring-2'
          )}
          style={{ left: room.labelAt[0] * size.width, top: room.labelAt[1] * size.height }}
          onClick={() => onSelect(index)}
        >
          <span className="block max-w-36 truncate">{roomName(room, index, unnamed, used)}</span>
          {room.measurement && (
            <span className="block tabular-nums">{formatRounded(room.measurement, locale)}</span>
          )}
        </button>
      ))}
    </>
  )
}
