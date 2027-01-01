'use client'

import type { JSX, ReactNode } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { BrandMarkIcon } from '@/components/ui/brand-mark-icon'
import { Button } from '@/components/ui/button'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import { formatRounded } from '../../../lib/tape-format'
import { RoomJudgements } from '../measure/room-judgements'

export function SheetCardFrame({
  title,
  sub,
  onClose,
  children,
  testid,
  className,
  phase,
  onCollapse,
}: {
  title: ReactNode
  sub?: ReactNode
  onClose: () => void
  onCollapse?: () => void
  children?: ReactNode
  testid: string
  className?: string
  phase?: string
}): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  return (
    <section
      role="dialog"
      aria-label={typeof title === 'string' ? title : undefined}
      data-testid={testid}
      data-review-card
      data-phase={phase}
      tabIndex={-1}
      className={cn('bg-popover text-popover-foreground pointer-events-auto flex max-h-full w-80 max-w-[calc(100vw-1.5rem)] flex-col rounded-overlay p-4 shadow-md', className)}
    >
      <div className="flex shrink-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-section text-foreground" aria-live="polite">{title}</h3>
          {sub && <p className="text-meta text-muted-foreground mt-0.5">{sub}</p>}
        </div>
        {onCollapse && (
          <Button type="button" variant="ghost" size="icon" className="-mt-1 size-8 shrink-0 pointer-coarse:size-11" aria-label={t('count.less')} onClick={onCollapse} data-testid={`${testid}-collapse`}>
            <ChevronDown className="size-4" aria-hidden />
          </Button>
        )}
        <Button type="button" variant="ghost" size="icon" className="-mt-1 -mr-1 size-8 shrink-0 pointer-coarse:size-11" aria-label={t('room.close')} onClick={onClose} data-testid={`${testid}-close`} data-attr="review-card-close">
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label={typeof title === 'string' ? title : undefined}
        data-testid={`${testid}-body`}
        className={cn('-mx-4 -mb-4 min-h-0 overflow-y-auto overscroll-contain rounded-b-overlay px-4 pb-4', FOCUS_RING_INSET)}
      >
        {children}
      </div>
    </section>
  )
}

function Stat({ value, label }: { value: string; label: string }): JSX.Element {
  return (
    <div className="min-w-0">
      <div className="text-section text-foreground tabular-nums">{value}</div>
      <div className="text-meta text-muted-foreground">{label}</div>
    </div>
  )
}

export interface PointedRoom {
  name: string
  number: string | null
  measurement: TapeMeasurement | null
  printedArea: string | null
  scan: boolean
  open?: boolean
}

export function RoomCard({
  room,
  kept,
  keeping,
  onKeep,
  onAsk,
  onClose,
}: {
  room: PointedRoom
  kept: boolean
  keeping: boolean
  onKeep: (() => void) | null
  onAsk: (() => void) | null
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  const { locale } = useLocale()
  const area = room.measurement ? formatRounded(room.measurement, locale) : null
  const perimeter =
    room.measurement?.perimeter != null
      ? formatRounded({ value: room.measurement.perimeter, low: room.measurement.perimeter - 0.05, high: room.measurement.perimeter + 0.05, unit: 'm' }, locale)
      : null
  const printedOnly = !area && room.printedArea
  return (
    <SheetCardFrame
      testid="sheet-room-card"
      title={room.name}
      sub={room.number ? t('room.numbered', { number: room.number }) : t('room.unnamed')}
      onClose={onClose}
    >
      <div className="mt-3 grid grid-cols-2 gap-3" data-testid="sheet-room-stats">
        {area && <Stat value={area} label={t('room.area')} />}
        {perimeter && !room.scan && <Stat value={perimeter} label={t('room.perimeter')} />}
        {printedOnly && <Stat value={room.printedArea ?? ''} label={t('room.asPrinted')} />}
        {!area && !printedOnly && <p className="text-meta text-muted-foreground col-span-2">{t(room.open ? 'room.openWalls' : 'room.noArea')}</p>}
      </div>
      {room.measurement && <RoomJudgements reading={room.measurement} className="mt-3 border-t pt-3" />}
      <div className="mt-4 flex flex-wrap gap-2">
        {onKeep && (
          <Button type="button" variant="secondary" size="sm" disabled={kept || keeping} onClick={onKeep} data-testid="sheet-room-keep" data-attr="review-room-keep" className="gap-1.5">
            {keeping ? <Spinner size="sm" /> : kept ? <Check className="size-3.5" aria-hidden /> : null}
            {kept ? t('room.kept') : t('room.keep')}
          </Button>
        )}
        {onAsk && (
          <Button type="button" variant="secondary" size="sm" onClick={onAsk} data-testid="sheet-room-ask" data-attr="review-room-ask" className="gap-1.5">
            <BrandMarkIcon className="size-3.5" aria-hidden />
            {t('room.ask')}
          </Button>
        )}
      </div>
    </SheetCardFrame>
  )
}
