'use client'

import { useId, useMemo, useState, type JSX } from 'react'
import { ChevronDown, Ruler, Scale, Table2, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { useLocale, useTranslations } from '@/i18n'
import { documentRoomsCopy } from '@/i18n/namespaces/document-rooms'
import { filesCopy } from '@/i18n/namespaces/files'
import { countedArea, roomTotals } from '@/lib/document-rooms/room-facts'
import type { RoomPageView, RoomView } from '@/lib/document-rooms/wire'
import { cn } from '@/lib/utils'
import { areaInDoubt, explainedByScale, roomTitle, stampOf, type RoomWords } from '../../lib/plan-rooms'
import { formatScaleRatio } from '../../lib/tape-format'
import { RoomJudgements } from '../review/measure/room-judgements'
import { useMovingArea } from './room-moves'
import type { PlanRooms } from './use-plan-rooms'

/** Opens the plan's own „Maßstab prüfen“; null where Messen is not offered. */
export type CheckScale = (() => void) | null

/** A disclosure or a way to the table: words with an icon, their text on the card's edge. */
const CARD_ACTION = 'text-foreground h-7 gap-1.5 rounded-full px-2 text-[length:inherit] pointer-coarse:h-11'

export function useRoomWords(): RoomWords {
  const t = useTranslations(documentRoomsCopy)
  const files = useTranslations(filesCopy)
  return useMemo<RoomWords>(
    () => ({
      unnamed: (number: number) => t('unnamed', { number }),
      use: (use) => files(`review.measure.rooms.use.${use}`),
    }),
    [files, t]
  )
}

export function useAreaText(): (value: number, doubt: boolean) => string {
  const t = useTranslations(documentRoomsCopy)
  const { locale } = useLocale()
  return useMemo(() => {
    const number = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    return (value: number, doubt: boolean) => {
      const area = t('area', { area: number.format(value) })
      return doubt ? t('nearly', { area }) : area
    }
  }, [locale, t])
}

export function RoomCard({
  room,
  page,
  index,
  rooms,
  checkScale = null,
}: {
  room: RoomView
  page: RoomPageView
  index: number
  rooms: PlanRooms
  checkScale?: CheckScale
}): JSX.Element {
  const t = useTranslations(documentRoomsCopy)
  const files = useTranslations(filesCopy)
  const { locale } = useLocale()
  const words = useRoomWords()
  const areaText = useAreaText()
  const [measured, setMeasured] = useState(false)
  const linesId = useId()
  const moving = useMovingArea(rooms.moves, room.id)
  const held = moving !== null && room.measurement ? { ...room, measurement: { ...room.measurement, value: moving } } : room
  const live = held !== room
  const scale = rooms.doubtOn(page.page)
  const doubt = areaInDoubt(room, scale)
  const area = countedArea(held, page)
  const name = roomTitle(room, index, words)
  const stamp = area === null ? null : stampOf(held)
  const stampShown = Boolean(stamp?.differs) && !explainedByScale(held, scale)
  const who = rooms.correctedBy(room)
  const undoable = who !== null && rooms.canCorrect
  const corrected = !who
    ? null
    : who.kind === 'carried'
      ? t('card.carried')
      : who.kind === 'you'
        ? t('card.correctedByYou')
        : who.kind === 'named'
          ? t('card.correctedBy', { name: who.name })
          : t('card.corrected')
  const missing =
    area !== null
      ? null
      : page.stale
        ? t('table.stale')
        : room.points.length === 0
          ? t('card.open')
          : room.noNumber
            ? files(`review.measure.refused.${room.noNumber.code}`)
            : t('card.noArea')
  const facts = stampShown || missing !== null || room.stampsInside >= 2 || (corrected !== null && !undoable)
  return (
    <Collapsible asChild open={measured}>
      <section aria-label={t('card.label', { name })} className="flex flex-col gap-3 p-3" data-room-id={room.id}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {area !== null && (
              <p
                className={cn('text-section tabular-nums', live && 'text-muted-foreground')}
                data-testid="plan-room-area"
                data-moving={live || undefined}
              >
                {areaText(area, doubt || live)}
              </p>
            )}
            <h3 className={cn('text-pretty', area !== null ? 'text-name' : 'text-section')}>{name}</h3>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('card.close')}
            data-testid="plan-room-close"
            onClick={rooms.close}
            className="text-muted-foreground hover:text-foreground -mt-0.5 -mr-1 size-7 rounded-full"
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        </div>
        {facts && (
          <div className="text-meta text-muted-foreground flex flex-col gap-0.5">
            {stampShown && stamp && (
              <p className="text-foreground tabular-nums" data-testid="plan-room-stamp">
                {t('card.stamp', { area: stamp.text })}
                {' · '}
                <span className="font-semibold">{t('card.differs')}</span>
              </p>
            )}
            {missing && <p data-testid="plan-room-missing">{missing}</p>}
            {room.stampsInside >= 2 && (
              <p data-testid="plan-room-stamps-inside">
                {room.stampsInside === 2 ? t('card.twoStamps') : t('card.stampsInside', { count: room.stampsInside })}
              </p>
            )}
            {corrected && !undoable && <p data-testid="plan-room-corrected">{corrected}</p>}
          </div>
        )}
        {corrected && undoable && (
          <div className="text-meta text-muted-foreground flex flex-wrap items-center justify-between gap-x-3 gap-y-2" data-testid="plan-room-corrected">
            <span>{corrected}</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="plan-room-undo"
              data-attr="plan-room-undo"
              disabled={rooms.saving === room.id}
              onClick={() => rooms.undo(room)}
              className="gap-1.5"
            >
              <Undo2 className="size-3.5" aria-hidden />
              {rooms.saving === room.id ? t('card.saving') : t('card.undo')}
            </Button>
          </div>
        )}
        <div className="text-meta -mx-2 -mt-1.5 -mb-1.5 flex flex-wrap items-center pointer-coarse:-my-3">
          {room.measurement && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={measured}
              aria-controls={measured ? linesId : undefined}
              data-testid="plan-room-how-measured"
              data-attr="plan-room-how-measured"
              onClick={() => setMeasured((open) => !open)}
              className={CARD_ACTION}
            >
              <Ruler className="size-3.5" aria-hidden />
              {t('card.howMeasured')}
              <ChevronDown
                data-testid="plan-room-how-measured-chevron"
                className={cn(
                  'text-muted-foreground duration-quick size-3 transition-transform ease-out motion-reduce:transition-none',
                  measured && 'rotate-180'
                )}
                aria-hidden
              />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="plan-room-all"
            data-attr="plan-room-all"
            onClick={() => rooms.openTable('card')}
            className={CARD_ACTION}
          >
            <Table2 className="size-3.5" aria-hidden />
            {t('card.allRooms')}
          </Button>
        </div>
        <CollapsibleContent id={linesId}>
          <HowMeasured room={room} page={page} locale={locale} checkScale={doubt ? checkScale : null} />
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

function HowMeasured({
  room,
  page,
  locale,
  checkScale,
}: {
  room: RoomView
  page: RoomPageView
  locale: string
  checkScale: CheckScale
}): JSX.Element | null {
  const t = useTranslations(documentRoomsCopy)
  const files = useTranslations(filesCopy)
  const areaText = useAreaText()
  const reading = room.measurement
  if (!reading) return null
  const outline = room.alternative.length > 0 ? t('card.outline.doubt') : room.method ? t(`card.outline.${room.method}`) : null
  const { stamps, stampsFit } = roomTotals([page])
  return (
    <div
      className="text-meta text-muted-foreground flex flex-col gap-0.5 tabular-nums"
      data-testid="plan-room-measured"
    >
      {!page.stale && <p>{t('card.interval', { low: areaText(reading.low, false), high: areaText(reading.high, false) })}</p>}
      {stamps > 0 && <p data-testid="plan-room-stamps-fit">{t('card.stampsFit', { fit: stampsFit, count: stamps })}</p>}
      {reading.scaleRatio !== null && (
        <p>{t('card.scale', { ratio: formatScaleRatio(reading.scaleRatio, locale), state: t(`card.scaleStates.${reading.scaleState}`) })}</p>
      )}
      {outline && !room.correction && <p>{outline}</p>}
      <RoomJudgements reading={reading} className="mt-1" />
      {checkScale && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="plan-room-check-scale"
          data-attr="plan-room-check-scale"
          onClick={checkScale}
          className="mt-1.5 gap-1.5 self-start"
        >
          <Scale className="size-3.5" aria-hidden />
          {files('review.measure.checkScale')}
        </Button>
      )}
    </div>
  )
}
