'use client'

import { useMemo, type JSX, type KeyboardEvent } from 'react'
import { Check, Download, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useDelayedFlag } from '@/hooks/use-transient-flag'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { TapeRequestError } from '@/lib/drawing-tape/client'
import type { DetectedRoom, TapeRooms } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import type { DetectedRooms } from '../../../hooks/use-detected-rooms'
import { reviewToast } from '../review-toaster'
import { downloadText, isRoom, maybeSeveral, readingText, roomName, roomsCsv, roomsTotal } from '../../../lib/detected-rooms'

type Translate = ReturnType<typeof useTranslations>

const roomKey = 'review.measure.rooms'

function Agreement({ room, t }: { room: DetectedRoom; t: Translate }): JSX.Element {
  const agrees = room.measurement?.printedCheck?.agrees
  if (agrees === true)
    return (
      <span className="text-success inline-flex items-center gap-1">
        <Check className="size-3.5" aria-hidden />
        {t(`${roomKey}.agrees`)}
      </span>
    )
  if (agrees === false)
    return (
      <span className="text-destructive inline-flex items-center gap-1">
        <TriangleAlert className="size-3.5" aria-hidden />
        {t(`${roomKey}.differs`)}
      </span>
    )
  return <span className="text-muted-foreground">–</span>
}

function moveFocus(event: KeyboardEvent<HTMLButtonElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const rows = Array.from(event.currentTarget.closest('tbody')?.querySelectorAll<HTMLButtonElement>('button[data-room]') ?? [])
  const at = rows.indexOf(event.currentTarget)
  const next = rows[at + (event.key === 'ArrowDown' ? 1 : -1)]
  if (!next) return
  event.preventDefault()
  next.focus()
}

function RoomRead({ room }: { room: DetectedRoom }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (!room.reading) return null
  return (
    <span className="text-meta block" data-testid="detected-room-use">
      <span className="text-muted-foreground block truncate">
        {isRoom(room) ? t(`${roomKey}.use.${room.reading.use}`) : t(`${roomKey}.notARoom`)}
      </span>
      {maybeSeveral(room) && <span className="text-attention block">{t(`${roomKey}.maybeSeveral`)}</span>}
    </span>
  )
}

function RoomRows({
  found,
  names,
  selected,
  onShow,
}: {
  found: TapeRooms
  names: string[]
  selected: number | null
  onShow: (index: number) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const withTolerance = (value: string, tolerance: string) => t('review.measure.withTolerance', { value, tolerance })
  return (
    <tbody>
      {found.rooms.map((room, index) => (
        <tr
          key={index}
          data-testid="detected-room-row"
          data-selected={selected === index || undefined}
          className={cn('border-t first:border-t-0 hover:bg-desk', selected === index && 'bg-selected')}
          onClick={() => onShow(index)}
        >
          <td className="max-w-32 py-2 pr-2 pl-3">
            <button
              type="button"
              data-room={index}
              data-testid="detected-room-show"
              className="text-name block w-full truncate text-left outline-none focus-visible:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              aria-label={t(`${roomKey}.show`, { room: names[index] })}
              aria-current={selected === index || undefined}
              onKeyDown={moveFocus}
              onClick={(event) => {
                event.stopPropagation()
                onShow(index)
              }}
            >
              {names[index]}
            </button>
            <RoomRead room={room} />
          </td>
          <td className="py-2 pr-2 text-right tabular-nums whitespace-nowrap">
            {room.measurement ? (
              readingText(room.measurement, locale, withTolerance)
            ) : (
              <span className="text-attention">{t(`${roomKey}.noNumber`)}</span>
            )}
          </td>
          <td className="text-muted-foreground py-2 pr-2 text-right tabular-nums whitespace-nowrap">{room.printedArea ?? '–'}</td>
          <td className="text-meta py-2 pr-3 whitespace-nowrap">
            <Agreement room={room} t={t} />
          </td>
        </tr>
      ))}
    </tbody>
  )
}

function Totals({ found }: { found: TapeRooms }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const total = roomsTotal(found)
  if (!total.reading) return null
  const withTolerance = (value: string, tolerance: string) => t('review.measure.withTolerance', { value, tolerance })
  return (
    <div className="border-t px-3 py-2" data-testid="detected-rooms-total">
      <p className="text-name flex justify-between gap-2">
        <span>{t(`${roomKey}.total`, { count: total.measured })}</span>
        <span className="tabular-nums">{readingText(total.reading, locale, withTolerance)}</span>
      </p>
      {total.unmeasured > 0 && (
        <p className="text-meta text-muted-foreground">{t(`${roomKey}.notCounted`, { count: total.unmeasured })}</p>
      )}
      {total.estimated && <p className="text-meta text-muted-foreground">{t(`${roomKey}.estimated`)}</p>}
      {total.notRooms > 0 && (
        <p className="text-meta text-muted-foreground">{t(`${roomKey}.notRooms`, { count: total.notRooms })}</p>
      )}
    </div>
  )
}

function FoundActions({ rooms, found, names }: { rooms: DetectedRooms; found: TapeRooms; names: string[] }): JSX.Element {
  const t = useTranslations(filesCopy)
  const keepingShown = useDelayedFlag(rooms.keeping)
  const measured = found.rooms.flatMap((room, index) => (room.measurement && isRoom(room) ? [{ index, body: names[index] }] : []))
  const keepAll = async () => {
    if (rooms.keeping) return
    try {
      const kept = await rooms.keep(measured)
      if (!kept) return
      toast.success(t(`${roomKey}.kept`, { count: kept.kept }), reviewToast())
      const changed = kept.skipped.filter((skip) => skip.reason === 'changed').length
      if (changed > 0) toast.warning(t(`${roomKey}.changed`, { count: changed }), reviewToast())
    } catch (error) {
      const stale = error instanceof TapeRequestError && error.status === 409
      toast.error(t(stale ? `${roomKey}.keepStale` : `${roomKey}.keepFailed`), reviewToast())
    }
  }
  const exportList = () => {
    const csv = (key: string) => t(`${roomKey}.csv.${key}` as `${typeof roomKey}.csv.room`)
    const head = { room: csv('room'), use: csv('use'), area: csv('area'), low: csv('low'), high: csv('high'), basis: csv('basis'), printed: csv('printed'), agrees: csv('agrees') }
    const copy = { head, yes: csv('yes'), no: csv('no'), measuredConfirmed: csv('measuredConfirmed'), measuredEstimated: csv('measuredEstimated'), notMeasured: csv('notMeasured') }
    const uses = found.rooms.map((room) => (room.reading ? (isRoom(room) ? t(`${roomKey}.use.${room.reading.use}`) : t(`${roomKey}.notARoom`)) : ''))
    downloadText(roomsCsv(found, names, copy, uses), t(`${roomKey}.fileName`, { page: rooms.page ?? 1 }))
  }
  return (
    <div className="flex flex-wrap gap-2 border-t px-3 py-2">
      {rooms.canKeep && (
        <Button
          size="sm"
          className="pointer-coarse:h-11"
          data-testid="detected-rooms-keep"
          disabled={measured.length === 0}
          aria-disabled={rooms.keeping || undefined}
          aria-busy={rooms.keeping || undefined}
          onClick={() => void keepAll()}
        >
          <StackedLabel busy={keepingShown} idle={t(`${roomKey}.keepAll`)} working={t(`${roomKey}.keeping`)} />
        </Button>
      )}
      <Button size="sm" variant="secondary" className="gap-1.5 pointer-coarse:h-11" data-testid="detected-rooms-export" onClick={exportList}>
        <Download className="size-3.5" aria-hidden />
        {t(`${roomKey}.export`)}
      </Button>
    </div>
  )
}

function Found({
  rooms,
  found,
  onShow,
  onSetScale,
}: {
  rooms: DetectedRooms
  found: TapeRooms
  onShow: (index: number) => void
  onSetScale?: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const names = useMemo(
    () =>
      found.rooms.map((room, index) =>
        roomName(
          room,
          index,
          (number) => t(`${roomKey}.unnamed`, { number }),
          (use, number) => `${t(`${roomKey}.use.${use}`)} ${number}`,
        ),
      ),
    [found.rooms, t],
  )
  if (found.rooms.length === 0)
    return (
      <div className="space-y-1 px-3 py-3" role="status" data-testid="detected-rooms-empty">
        <p className="text-name">{t(`${roomKey}.empty`)}</p>
        <p className="text-meta text-muted-foreground">{t(`${roomKey}.emptyHelp`)}</p>
      </div>
    )
  const unscaled = found.rooms.every((room) => !room.measurement)
  return (
    <>
      {unscaled && (
        <div className="text-meta border-b px-3 py-2" role="status" data-testid="detected-rooms-no-scale">
          <p className="text-attention">{t(`${roomKey}.noScale`)}</p>
          {onSetScale && (
            <Button size="sm" variant="secondary" className="mt-2 pointer-coarse:h-11" data-testid="detected-rooms-set-scale" onClick={onSetScale}>
              {t('review.measure.setScale')}
            </Button>
          )}
        </div>
      )}
      <div className="min-h-0 overflow-y-auto">
        <table className="text-meta w-full" data-testid="detected-rooms-table">
          <thead className="text-muted-foreground sticky top-0 bg-sheet">
            <tr>
              <th scope="col" className="py-1.5 pr-2 pl-3 text-left font-medium">{t(`${roomKey}.columns.room`)}</th>
              <th scope="col" className="py-1.5 pr-2 text-right font-medium">{t(`${roomKey}.columns.area`)}</th>
              <th scope="col" className="py-1.5 pr-2 text-right font-medium">{t(`${roomKey}.columns.printed`)}</th>
              <th scope="col" className="py-1.5 pr-3 text-left font-medium">{t(`${roomKey}.columns.check`)}</th>
            </tr>
          </thead>
          <RoomRows found={found} names={names} selected={rooms.selected} onShow={onShow} />
        </table>
        {found.capped && <p className="text-meta text-muted-foreground px-3 py-2">{t(`${roomKey}.capped`)}</p>}
      </div>
      <Totals found={found} />
      <FoundActions rooms={rooms} found={found} names={names} />
    </>
  )
}

function Waiting({ rooms, onRetry }: { rooms: DetectedRooms; onRetry: () => void }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (rooms.phase === 'detecting')
    return (
      <p className="text-meta text-muted-foreground px-3 py-3" role="status" data-testid="detected-rooms-detecting">
        {t(`${roomKey}.detecting`)}
      </p>
    )
  if (rooms.phase === 'refused')
    return (
      <p className="text-meta text-attention px-3 py-3" role="alert" data-testid="detected-rooms-refused" title={rooms.refusal?.remedy}>
        {t(`review.measure.refused.${rooms.refusal?.code ?? 'other'}`)}
      </p>
    )
  if (rooms.phase === 'failed')
    return (
      <div className="px-3 py-3" role="alert" data-testid="detected-rooms-failed">
        <p className="text-meta text-destructive">{t(`${roomKey}.failed`)}</p>
        <Button size="sm" variant="secondary" className="mt-2 pointer-coarse:h-11" data-testid="detected-rooms-retry" onClick={onRetry}>
          {t(`${roomKey}.retry`)}
        </Button>
      </div>
    )
  return null
}

export function DetectedRoomsPanel({
  rooms,
  onShow,
  onSetScale,
  column = false,
  onClose,
}: {
  rooms: DetectedRooms
  onShow?: (page: number, room: DetectedRoom) => void
  onSetScale?: (page: number) => void
  column?: boolean
  onClose?: () => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { page, found } = rooms
  if (rooms.phase === 'idle' || page === null) return null
  const show = (index: number) => {
    rooms.select(index)
    const room = found?.rooms[index]
    if (room) onShow?.(page, room)
  }
  return (
    <section
      aria-label={t(`${roomKey}.title`, { page })}
      data-testid="detected-rooms-panel"
      data-phase={rooms.phase}
      className={
        column
          ? 'bg-sheet flex w-[22rem] shrink-0 flex-col overflow-hidden border-l max-sm:hidden'
          : 'bg-sheet pointer-events-auto absolute top-12 right-0 flex max-h-[calc(100dvh-12rem)] pointer-coarse:top-[3.75rem] w-[22rem] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-lg shadow-sm'
      }
    >
      <header className="flex items-center gap-2 border-b py-1.5 pr-1.5 pl-3">
        <h2 className="text-name flex-1">{t(`${roomKey}.title`, { page })}</h2>
        <Button
          size="icon"
          variant="ghost"
          className="size-8 pointer-coarse:size-11"
          aria-label={t(`${roomKey}.close`)}
          data-testid="detected-rooms-close"
          onClick={onClose ?? rooms.clear}
        >
          <X className="size-4" aria-hidden />
        </Button>
      </header>
      {rooms.phase === 'found' && found ? (
        <Found key={`${page}:${found.rooms.length}`} rooms={rooms} found={found} onShow={show} onSetScale={onSetScale && (() => onSetScale(page))} />
      ) : (
        <Waiting rooms={rooms} onRetry={() => rooms.detect(page)} />
      )}
    </section>
  )
}
