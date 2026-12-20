'use client'

import { AlertTriangle, Check } from 'lucide-react'
import type { JSX } from 'react'
import { MeasureLine } from '@/components/ui/measure-mark'
import { measureLabelClass } from '@/components/ui/measure-mark-recipe'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { TapeRooms } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import type { PageSize } from '../../../hooks/use-sheet-tape'
import { roomChipAt } from '../../../lib/room-chip'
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
      {found.rooms.map((room, index) => {
        const printed = room.stamp.length > 0
        if (printed && !room.measurement) return null
        const [x, y] = printed ? roomChipAt(room.points, room.labelAt, room.stamp.length + (room.printedArea ? 1 : 0)) : room.labelAt
        const agrees = room.measurement?.printedCheck?.agrees ?? null
        return (
          <button
            key={index}
            type="button"
            tabIndex={-1}
            aria-hidden
            data-testid="detected-room-label"
            data-printed={printed || undefined}
            className={cn(
              measureLabelClass('paper', !room.measurement),
              'pointer-events-auto absolute z-30 -translate-x-1/2 cursor-pointer text-center leading-tight',
              printed ? 'inline-flex items-center gap-1' : '-translate-y-1/2',
              selected === index && 'ring-foreground ring-2'
            )}
            style={{ left: x * size.width, top: y * size.height }}
            onClick={() => onSelect(index)}
          >
            {!printed && <span className="block max-w-36 truncate">{roomName(room, index, unnamed, used)}</span>}
            {room.measurement && <span className="block tabular-nums">{formatRounded(room.measurement, locale)}</span>}
            {printed && <PrintedCheck agrees={agrees} />}
          </button>
        )
      })}
    </>
  )
}

function PrintedCheck({ agrees }: { agrees: boolean | null }): JSX.Element | null {
  if (agrees === true) return <Check className="text-success size-3" strokeWidth={2.5} />
  if (agrees === false) return <AlertTriangle className="text-warning size-3" strokeWidth={2.5} />
  return null
}
