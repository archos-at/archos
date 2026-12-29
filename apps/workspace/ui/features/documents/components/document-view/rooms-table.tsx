'use client'

import { useEffect, useRef, type JSX } from 'react'
import { Download, SquareDashed } from 'lucide-react'
import { TextSwap } from '@/components/motion/text-swap'
import { Button } from '@/components/ui/button'
import { InspectorGroup, InspectorSection } from '@/components/ui/inspector-group'
import { useTranslations } from '@/i18n'
import { documentRoomsCopy } from '@/i18n/namespaces/document-rooms'
import { filesCopy } from '@/i18n/namespaces/files'
import type { RoomPageView, RoomTotals } from '@/lib/document-rooms/wire'
import { cn } from '@/lib/utils'
import {
  areaInDoubt,
  explainedByScale,
  roomLines,
  roomTitle,
  stampOf,
  type RoomLine,
  type RoomWords,
} from '../../lib/plan-rooms'
import { useAreaText, useRoomWords } from './room-card'
import type { PlanRooms } from './use-plan-rooms'

const PAGE_NOTES = { failed: 'table.failed', scan: 'table.scan', too_dense: 'table.tooDense', reading: 'table.reading' } as const

type AreaText = (value: number, doubt: boolean) => string

const failedNow = (page: RoomPageView) => page.state === 'failed'

/** „≈“ before a sum only when an area it adds was measured at a scale in doubt. */
const sumInDoubt = (rooms: PlanRooms, lines: readonly RoomLine[]) =>
  lines.some((line) => line.area !== null && areaInDoubt(line.room, rooms.doubtOn(line.page.page)))

const leavesRoomsOut = (totals: RoomTotals) => totals.measured < totals.rooms - totals.outdoorRooms

/** „Räume“ in Details: the count and sum of every page read, each page that failed with „Erneut lesen“, the table behind „Alle Räume“, and „Raum messen“. */
export function RoomsDetails({
  rooms,
  measure = null,
  className,
}: {
  rooms: PlanRooms
  measure?: (() => void) | null
  className?: string
}): JSX.Element | null {
  const t = useTranslations(documentRoomsCopy)
  const files = useTranslations(filesCopy)
  const areaText = useAreaText()
  const { totals } = rooms
  const read = rooms.enabled && totals.rooms > 0
  const sum = areaText(totals.sum, sumInDoubt(rooms, roomLines(rooms.pages).filter((line) => !line.outdoor)))
  const summary =
    totals.measured > 0
      ? leavesRoomsOut(totals)
        ? t('table.summaryPart', { count: totals.rooms, sum, measured: totals.measured })
        : t('table.summary', { count: totals.rooms, sum })
      : totals.withoutArea > 0
        ? t('table.noArea', { count: totals.withoutArea })
        : t('table.count', { count: totals.rooms })
  const failed = rooms.enabled ? rooms.pages.filter(failedNow) : []
  if (!read && !measure && failed.length === 0) return null
  const { open } = rooms.table
  const take = measure && (
    <button
      type="button"
      data-testid="document-details-take-room"
      data-attr="drawing-room-open"
      onClick={measure}
      className="text-foreground hover:bg-hover text-meta h-7 rounded-full px-2 font-medium pointer-coarse:h-11"
    >
      {files('preview.drawingTools.takeRoom')}
    </button>
  )
  return (
    <InspectorSection
      label={t('table.title')}
      icon={SquareDashed}
      className={className}
      data-testid="rooms-details"
      action={
        <span className="flex items-center gap-1">
          {take}
          {read && (
            <button
              type="button"
              aria-expanded={open}
              data-testid="rooms-details-toggle"
              data-attr="rooms-details-toggle"
              onClick={() => (open ? rooms.closeTable() : rooms.openTable('details'))}
              className="text-foreground hover:bg-hover text-meta h-7 rounded-full px-2 font-medium pointer-coarse:h-11"
            >
              <TextSwap>{open ? t('table.close') : t('table.open')}</TextSwap>
            </button>
          )}
        </span>
      }
    >
      <InspectorGroup>
        {(read || measure) && (
          <p className="text-meta text-muted-foreground px-3 py-2 tabular-nums" data-testid="rooms-details-summary">
            {read ? summary : files('preview.drawingTools.hint.room')}
          </p>
        )}
        {failed.map((page) => (
          <p
            key={page.page}
            className="text-meta text-muted-foreground flex items-center gap-2 px-3 py-1"
            data-testid="rooms-details-failed"
          >
            <span className="min-w-0 flex-1">{`${t('table.page', { page: page.page })} · ${t('table.failed')}`}</span>
            <button
              type="button"
              data-testid="rooms-details-retry"
              data-attr="rooms-details-retry"
              disabled={rooms.reading.has(page.page)}
              onClick={() => rooms.retry(page.page)}
              className="text-foreground hover:bg-hover h-7 shrink-0 rounded-full px-2 font-medium disabled:opacity-50 pointer-coarse:h-11"
            >
              <TextSwap>{rooms.reading.has(page.page) ? t('table.retrying') : t('table.retry')}</TextSwap>
            </button>
          </p>
        ))}
        {read && open && <RoomsTable rooms={rooms} areaText={areaText} />}
      </InspectorGroup>
    </InspectorSection>
  )
}

function RoomsTable({ rooms, areaText }: { rooms: PlanRooms; areaText: AreaText }): JSX.Element {
  const t = useTranslations(documentRoomsCopy)
  const words = useRoomWords()
  const { totals } = rooms
  const lines = roomLines(rooms.pages)
  const shownPages = new Set(lines.map((line) => line.page.page)).size
  const inside = lines.filter((line) => !line.outdoor)
  const outdoor = lines.filter((line) => line.outdoor)
  const box = useRef<HTMLDivElement | null>(null)
  const { aim } = rooms.table
  const { dropAim } = rooms
  useEffect(() => {
    const table = box.current
    if (!aim || !table) return
    if (aim.loaded) {
      const row = Array.from(table.querySelectorAll<HTMLElement>('[data-testid="rooms-table-row"]')).find(
        (shown) => shown.dataset.roomId === aim.room
      )
      const target = row ?? table.querySelector<HTMLElement>('[data-testid="rooms-table-list"]')
      target?.scrollIntoView?.({ block: 'center' })
      target?.focus({ preventScroll: true })
      dropAim()
      return
    }
    const away = ({ target }: FocusEvent) => {
      const moved = target as Node | null
      if (moved && !table.contains(moved) && !moved.contains?.(table)) dropAim()
    }
    document.addEventListener('focusin', away)
    return () => document.removeEventListener('focusin', away)
  }, [aim, dropAim])
  const notes = rooms.pages.filter((page) => (page.state !== 'read' || page.stale) && !failedNow(page))
  const row = (line: RoomLine, pageHead: boolean) => (
    <RoomRow
      key={line.room.id}
      line={line}
      rooms={rooms}
      pageHead={pageHead}
      areaText={areaText}
      words={words}
    />
  )
  return (
    <div ref={box} data-testid="rooms-table" className="border-base flex flex-col border-t">
      {rooms.table.more && (
        <p className="text-meta text-muted-foreground px-3 pt-2" data-testid="rooms-table-covers">
          {t('table.covers', { shown: shownPages, count: totals.pages })}
        </p>
      )}
      <ul
        aria-label={t('table.title')}
        tabIndex={-1}
        data-testid="rooms-table-list"
        className="flex flex-col"
      >
        {inside.map((line, at) =>
          row(line, shownPages > 1 && line.page.page !== inside[at - 1]?.page.page)
        )}
      </ul>
      {totals.measured > 0 ? (
        <p className="border-base text-name flex items-baseline gap-2 border-t px-3 py-2" data-testid="rooms-table-sum">
          <span className="flex-1 font-medium">
            {leavesRoomsOut(totals) ? t('table.sumPart', { measured: totals.measured }) : t('table.sum')}
          </span>
          <span className="font-medium tabular-nums">{areaText(totals.sum, sumInDoubt(rooms, inside))}</span>
        </p>
      ) : (
        totals.withoutArea > 0 && (
          <p className="border-base text-meta text-muted-foreground border-t px-3 py-2" data-testid="rooms-table-no-sum">
            {t('table.noArea', { count: totals.withoutArea })}
          </p>
        )
      )}
      {totals.measured > 0 && totals.withoutArea > 0 && (
        <p
          className="text-meta text-muted-foreground px-3 pb-2"
          data-testid="rooms-table-without-area"
        >
          {t('table.withoutArea', { count: totals.withoutArea })}
        </p>
      )}
      {totals.stamps > 0 && (
        <p
          className="text-meta text-muted-foreground px-3 pb-2 tabular-nums"
          data-testid="rooms-table-stamps-fit"
        >
          {t('card.stampsFit', { fit: totals.stampsFit, count: totals.stamps })}
        </p>
      )}
      {(outdoor.length > 0 || totals.outdoorSum > 0) && (
        <>
          <p className="border-base text-meta text-muted-foreground flex items-baseline gap-2 border-t px-3 pt-2">
            <span className="text-foreground flex-1 font-medium">{t('table.outdoor')}</span>
            {totals.outdoorSum > 0 && (
              <span className="tabular-nums">
                {`${areaText(totals.outdoorSum, sumInDoubt(rooms, outdoor))} · ${t('table.outdoorNote')}`}
              </span>
            )}
          </p>
          <ul
            aria-label={t('table.outdoor')}
            className="flex flex-col"
            data-testid="rooms-table-outdoor"
          >
            {outdoor.map((line) => row(line, false))}
          </ul>
        </>
      )}
      {notes.map((page) => (
        <p key={page.page} className="text-meta text-muted-foreground px-3 pb-1">
          {`${t('table.page', { page: page.page })} · ${t(page.stale ? 'table.stale' : PAGE_NOTES[page.state as keyof typeof PAGE_NOTES] ?? 'table.failed')}`}
        </p>
      ))}
      <div className="border-base flex flex-wrap items-center gap-2 border-t px-3 py-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="gap-1.5"
          data-testid="rooms-table-export"
          data-attr="rooms-table-export"
          disabled={rooms.exporting}
          onClick={rooms.exportList}
        >
          <Download className="size-3.5" aria-hidden />
          {t('table.export')}
        </Button>
        {rooms.table.more && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="rooms-table-more"
            data-attr="rooms-table-more"
            disabled={rooms.table.loading}
            onClick={rooms.loadMore}
          >
            {t('table.more')}
          </Button>
        )}
      </div>
    </div>
  )
}

function RoomRow({
  line,
  rooms,
  pageHead,
  areaText,
  words,
}: {
  line: RoomLine
  rooms: PlanRooms
  pageHead: boolean
  areaText: AreaText
  words: RoomWords
}): JSX.Element {
  const t = useTranslations(documentRoomsCopy)
  const { room, page, index, area } = line
  const scale = rooms.doubtOn(page.page)
  const stamp = area === null || explainedByScale(room, scale) ? null : stampOf(room)
  const chosen = rooms.selected?.id === room.id
  return (
    <li>
      {pageHead && <p className="text-meta text-muted-foreground px-3 pt-2">{t('table.page', { page: page.page })}</p>}
      <button
        type="button"
        aria-current={chosen || undefined}
        data-testid="rooms-table-row"
        data-attr="rooms-table-row"
        data-room-id={room.id}
        onClick={(event) => rooms.show(room, event.currentTarget)}
        className={cn(
          'hover:bg-hover flex w-full flex-col px-3 py-1.5 text-left pointer-coarse:min-h-11',
          chosen && 'bg-selected'
        )}
      >
        <span className="text-name flex w-full items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate">{roomTitle(room, index, words)}</span>
          <span className={cn('shrink-0 tabular-nums', area === null && 'text-muted-foreground')}>
            {area === null ? '–' : areaText(area, areaInDoubt(room, scale))}
          </span>
        </span>
        {stamp?.differs && (
          <span className="text-meta text-foreground tabular-nums" data-testid="rooms-table-stamp">
            {`${t('card.stamp', { area: stamp.text })} · `}
            <span className="font-medium">{t('card.differs')}</span>
          </span>
        )}
        {area === null && room.points.length === 0 && <span className="text-meta text-muted-foreground">{t('card.open')}</span>}
      </button>
    </li>
  )
}
