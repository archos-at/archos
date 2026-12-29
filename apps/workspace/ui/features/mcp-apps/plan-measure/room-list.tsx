'use client'

import { useMemo, useState } from 'react'
import { Check, TriangleAlert } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { DetectedRoom, TapeRooms } from '@/lib/drawing-tape/wire'
import { formatRounded, formatTolerance, isRoom, roomName, roomsTotal } from '@/features/documents/measured'
import { cn } from '@/lib/utils'
import { AskAbout } from '../host/ask-about'
import type { HostApp } from '../host/host-app'
import type { Tag } from './measured-sheet'
import { boxOf, byUrgency, tagSeatOf, toneOf, type Mark, type Tone } from './measured-of-result'

const FIRST_ROOMS = 6

export interface RoomRow {
  /** The room's place in the answer: what the keep names it by. */
  id: number
  room: DetectedRoom
  name: string
  tone: Tone
}

export function useRoomRows(found: TapeRooms) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  return useMemo(() => {
    const named = found.rooms.map((room, id): RoomRow => ({ id, room, name: roomName(room, id, (number) => t('planMeasure.unnamed', { number })), tone: toneOf(room) }))
    const rows = byUrgency(named.filter(({ room }) => isRoom(room)))
    const outlined = rows.filter(({ room }) => room.points.length >= 3)
    const marks = outlined.map(({ id, room, tone }): Mark => ({ id, points: room.points, closed: true, tone }))
    const tags = outlined.flatMap(({ id, room, tone }): Tag[] =>
      room.measurement ? [{ id, tone, ...tagSeatOf(room), width: boxOf(room.points).w, text: formatRounded(room.measurement, locale) }] : [],
    )
    return { rows, marks, tags, total: roomsTotal(found).reading }
  }, [found, locale, t])
}

interface RoomListProps {
  app: HostApp
  page: number
  rows: readonly RoomRow[]
  picked: number | null
  onPick: (id: number) => void
}

export function RoomList({ app, page, rows, picked, onPick }: RoomListProps) {
  const t = useTranslations(mcpAppsCopy)
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.filter((row, index) => index < FIRST_ROOMS || row.id === picked)
  return (
    <>
      <ul className="flex flex-col gap-1" data-testid="measured-rooms">
        {shown.map((row) => (
          <li key={row.id} data-tone={row.tone} data-testid="measured-room" className={cn('rounded-surface', picked === row.id && 'bg-desk')}>
            <RoomButton row={row} active={picked === row.id} onPick={() => onPick(row.id)} />
            <Arrival evenly>
              {picked === row.id && (
                <div className="px-3 pb-3">
                  <RoomAsk app={app} page={page} row={row} />
                </div>
              )}
            </Arrival>
          </li>
        ))}
      </ul>
      {shown.length < rows.length && (
        <Button variant="secondary" size="sm" className="self-start" data-testid="measured-rooms-all" onClick={() => setAll(true)}>
          {t('planMeasure.all', { count: rows.length })}
        </Button>
      )}
    </>
  )
}

function RoomButton({ row: { room, name, tone }, active, onPick }: { row: RoomRow; active: boolean; onPick: () => void }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const agrees = room.measurement?.printedCheck?.agrees
  return (
    <button
      type="button"
      aria-pressed={active}
      data-testid="measured-room-show"
      onClick={onPick}
      className={cn('rounded-surface flex w-full items-baseline justify-between gap-4 p-3 text-left text-sm transition-colors duration-quick', !active && 'hover:bg-hover', FOCUS_RING)}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium break-words">{name}</span>
        {room.printedArea && (
          <span className={cn('text-muted-foreground flex items-center gap-1 text-xs', tone === 'differs' && 'text-destructive')}>
            {agrees === true && <Check aria-hidden className="text-success size-3.5" />}
            {agrees === false && <TriangleAlert aria-hidden className="size-3.5" />}
            {t(agrees === false ? 'planMeasure.stampDiffers' : agrees === true ? 'planMeasure.stampAgrees' : 'planMeasure.stamp', { text: room.printedArea })}
          </span>
        )}
      </span>
      {room.measurement ? (
        <span className="shrink-0 text-right whitespace-nowrap tabular-nums">
          {formatRounded(room.measurement, locale)}
          <span className="text-muted-foreground block text-xs">± {formatTolerance(room.measurement, locale)}</span>
        </span>
      ) : (
        <span className="text-muted-foreground shrink-0 text-xs">{t(room.points.length === 0 ? 'planMeasure.notClosed' : 'planMeasure.noArea')}</span>
      )}
    </button>
  )
}

function RoomAsk({ app, page, row: { name, room } }: { app: HostApp; page: number; row: RoomRow }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const value = room.measurement ? formatRounded(room.measurement, locale) : t('planMeasure.noArea')
  return <AskAbout app={app} question={t('planMeasure.askRoom', { name, page, value, printed: room.printedArea ?? '–' })} />
}
