'use client'

import type { JSX } from 'react'
import { Download, SquareDashed } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InspectorGroup, InspectorSection } from '@/components/ui/inspector-group'
import { useTranslations } from '@/i18n'
import { documentRoomsCopy } from '@/i18n/namespaces/document-rooms'
import { cn } from '@/lib/utils'
import { inDoubt, roomsTally, roomTitle, stampOf, type RoomLine } from '../../lib/plan-rooms'
import { useAreaText, useRoomWords } from './plan-rooms'
import type { PlanRooms } from './use-plan-rooms'

const PAGE_NOTES = { failed: 'table.failed', scan: 'table.scan', too_dense: 'table.tooDense', reading: 'table.reading' } as const

/** „Räume“ in Details: the count and sum once rooms were read, and the table behind „Alle Räume“. */
export function RoomsDetails({ rooms, className }: { rooms: PlanRooms; className?: string }): JSX.Element | null {
  const t = useTranslations(documentRoomsCopy)
  const areaText = useAreaText()
  const tally = roomsTally(rooms.pages)
  if (!rooms.enabled || tally.lines.length === 0) return null
  const doubt = rooms.pages.some((page) => inDoubt(rooms.doubtOn(page.page)))
  const { open } = rooms.table
  return (
    <InspectorSection
      label={t('table.title')}
      icon={SquareDashed}
      className={className}
      data-testid="rooms-details"
      action={
        <button
          type="button"
          aria-expanded={open}
          data-testid="rooms-details-toggle"
          data-attr="rooms-details-toggle"
          onClick={() => (open ? rooms.closeTable() : rooms.openTable('details'))}
          className="text-foreground hover:bg-hover text-meta h-7 rounded-full px-2 font-medium pointer-coarse:h-11"
        >
          {open ? t('table.close') : t('table.open')}
        </button>
      }
    >
      <InspectorGroup>
        <p className="text-meta text-muted-foreground px-3 py-2 tabular-nums" data-testid="rooms-details-summary">
          {t('table.summary', { count: tally.lines.length, sum: areaText(tally.sum, doubt) })}
        </p>
        {open && <RoomsTable rooms={rooms} />}
      </InspectorGroup>
    </InspectorSection>
  )
}

export function RoomsTable({ rooms }: { rooms: PlanRooms }): JSX.Element {
  const t = useTranslations(documentRoomsCopy)
  const areaText = useAreaText()
  const tally = roomsTally(rooms.pages)
  const doubt = rooms.pages.some((page) => inDoubt(rooms.doubtOn(page.page)))
  const severalPages = new Set(tally.lines.map((line) => line.page.page)).size > 1
  const inside = tally.lines.filter((line) => !line.outdoor)
  const outdoor = tally.lines.filter((line) => line.outdoor)
  const notes = rooms.pages.filter((page) => page.state !== 'read' || page.stale)
  return (
    <div data-testid="rooms-table" className="border-base flex flex-col border-t">
      <ul aria-label={t('table.title')} className="flex flex-col">
        {inside.map((line, at) => (
          <RoomRow key={line.room.id} line={line} rooms={rooms} pageHead={severalPages && line.page.page !== inside[at - 1]?.page.page} />
        ))}
      </ul>
      <p className="border-base text-name flex items-baseline gap-2 border-t px-3 py-2" data-testid="rooms-table-sum">
        <span className="flex-1 font-medium">{t('table.sum')}</span>
        <span className="font-medium tabular-nums">{areaText(tally.sum, doubt)}</span>
      </p>
      {tally.withoutArea > 0 && (
        <p className="text-meta text-muted-foreground px-3 pb-2" data-testid="rooms-table-without-area">
          {t('table.withoutArea', { count: tally.withoutArea })}
        </p>
      )}
      {outdoor.length > 0 && (
        <>
          <p className="border-base text-meta text-muted-foreground flex items-baseline gap-2 border-t px-3 pt-2">
            <span className="text-foreground flex-1 font-medium">{t('table.outdoor')}</span>
            <span className="tabular-nums">{`${areaText(tally.outdoorSum, doubt)} · ${t('table.outdoorNote')}`}</span>
          </p>
          <ul aria-label={t('table.outdoor')} className="flex flex-col" data-testid="rooms-table-outdoor">
            {outdoor.map((line) => (
              <RoomRow key={line.room.id} line={line} rooms={rooms} pageHead={false} />
            ))}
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

function RoomRow({ line, rooms, pageHead }: { line: RoomLine; rooms: PlanRooms; pageHead: boolean }): JSX.Element {
  const t = useTranslations(documentRoomsCopy)
  const words = useRoomWords()
  const areaText = useAreaText()
  const { room, page, index, area } = line
  const stamp = area === null ? null : stampOf(room)
  const chosen = rooms.selected?.id === room.id
  const doubt = inDoubt(rooms.doubtOn(page.page))
  return (
    <li>
      {pageHead && <p className="text-meta text-muted-foreground px-3 pt-2">{t('table.page', { page: page.page })}</p>}
      <button
        type="button"
        aria-current={chosen || undefined}
        data-testid="rooms-table-row"
        data-attr="rooms-table-row"
        onClick={() => rooms.show(room)}
        className={cn(
          'hover:bg-hover flex w-full flex-col px-3 py-1.5 text-left pointer-coarse:min-h-11',
          chosen && 'bg-selected'
        )}
      >
        <span className="text-name flex w-full items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate">{roomTitle(room, index, words)}</span>
          <span className={cn('shrink-0 tabular-nums', area === null && 'text-muted-foreground')}>
            {area === null ? '–' : areaText(area, doubt)}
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
