'use client'

import { useMemo, useState, type JSX } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { documentRoomsCopy } from '@/i18n/namespaces/document-rooms'
import { filesCopy } from '@/i18n/namespaces/files'
import { countedArea, roomTotals } from '@/lib/document-rooms/room-facts'
import type { RoomPageView, RoomView } from '@/lib/document-rooms/wire'
import { areaInDoubt, explainedByScale, roomTitle, stampOf, type RoomWords } from '../../lib/plan-rooms'
import { formatScaleRatio } from '../../lib/tape-format'
import { RoomJudgements } from '../review/measure/room-judgements'
import type { PlanRooms } from './use-plan-rooms'

const CARD_ACTION = 'text-foreground h-7 rounded-full px-1.5 text-[length:inherit] pointer-coarse:h-11'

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

export function RoomCard({ room, page, index, rooms }: { room: RoomView; page: RoomPageView; index: number; rooms: PlanRooms }): JSX.Element {
  const t = useTranslations(documentRoomsCopy)
  const files = useTranslations(filesCopy)
  const { locale } = useLocale()
  const words = useRoomWords()
  const areaText = useAreaText()
  const [measured, setMeasured] = useState(false)
  const scale = rooms.doubtOn(page.page)
  const doubt = areaInDoubt(room, scale)
  const area = countedArea(room, page)
  const name = roomTitle(room, index, words)
  const stamp = area === null ? null : stampOf(room)
  const who = rooms.correctedBy(room)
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
  return (
    <section aria-label={t('card.label', { name })} className="flex flex-col gap-1.5 p-3" data-room-id={room.id}>
      <div className="flex items-start gap-2">
        <h3 className="text-name min-w-0 flex-1 text-pretty">
          <span className="font-medium">{name}</span>
          {area !== null && (
            <span className="text-foreground tabular-nums" data-testid="plan-room-area">
              {` · ${areaText(area, doubt)}`}
            </span>
          )}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('card.close')}
          data-testid="plan-room-close"
          onClick={rooms.close}
          className="text-muted-foreground hover:text-foreground -mt-1 -mr-1 size-7 rounded-full"
        >
          <X className="size-3.5" aria-hidden />
        </Button>
      </div>
      {stamp?.differs && !explainedByScale(room, scale) && (
        <p className="text-meta text-foreground tabular-nums" data-testid="plan-room-stamp">
          {t('card.stamp', { area: stamp.text })}
          {' · '}
          <span className="font-medium">{t('card.differs')}</span>
        </p>
      )}
      {missing && (
        <p className="text-meta text-muted-foreground" data-testid="plan-room-missing">
          {missing}
        </p>
      )}
      {room.stampsInside >= 2 && (
        <p className="text-meta text-muted-foreground" data-testid="plan-room-stamps-inside">
          {room.stampsInside === 2 ? t('card.twoStamps') : t('card.stampsInside', { count: room.stampsInside })}
        </p>
      )}
      {who && (
        <p className="text-meta text-muted-foreground flex flex-wrap items-center gap-x-1.5" data-testid="plan-room-corrected">
          <span>
            {who.kind === 'carried'
              ? t('card.carried')
              : who.kind === 'you'
                ? t('card.correctedByYou')
                : who.kind === 'named'
                  ? t('card.correctedBy', { name: who.name })
                  : t('card.corrected')}
          </span>
          {rooms.canCorrect && (
            <Button
              type="button"
              variant="inline"
              data-testid="plan-room-undo"
              data-attr="plan-room-undo"
              disabled={rooms.saving === room.id}
              onClick={() => rooms.undo(room)}
              className="pointer-coarse:min-h-11"
            >
              {rooms.saving === room.id ? t('card.saving') : t('card.undo')}
            </Button>
          )}
        </p>
      )}
      {measured && <HowMeasured room={room} page={page} locale={locale} />}
      <div className="text-meta -mx-1 flex flex-wrap items-center">
        {room.measurement && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={measured}
            data-testid="plan-room-how-measured"
            data-attr="plan-room-how-measured"
            onClick={() => setMeasured((open) => !open)}
            className={CARD_ACTION}
          >
            {t('card.howMeasured')}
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
          {t('card.allRooms')}
        </Button>
      </div>
    </section>
  )
}

function HowMeasured({ room, page, locale }: { room: RoomView; page: RoomPageView; locale: string }): JSX.Element | null {
  const t = useTranslations(documentRoomsCopy)
  const areaText = useAreaText()
  const reading = room.measurement
  if (!reading) return null
  const outline = room.alternative.length > 0 ? t('card.outline.doubt') : room.method ? t(`card.outline.${room.method}`) : null
  const { stamps, stampsFit } = roomTotals([page])
  return (
    <div className="text-meta text-muted-foreground flex flex-col gap-0.5 tabular-nums" data-testid="plan-room-measured">
      {!page.stale && <p>{t('card.interval', { low: areaText(reading.low, false), high: areaText(reading.high, false) })}</p>}
      {stamps > 0 && <p data-testid="plan-room-stamps-fit">{t('card.stampsFit', { fit: stampsFit, count: stamps })}</p>}
      {reading.scaleRatio !== null && (
        <p>{t('card.scale', { ratio: formatScaleRatio(reading.scaleRatio, locale), state: t(`card.scaleStates.${reading.scaleState}`) })}</p>
      )}
      {outline && !room.correction && <p>{outline}</p>}
      <RoomJudgements reading={reading} className="mt-1" />
    </div>
  )
}
