'use client'

import type { JSX, ReactNode } from 'react'
import { Check, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import type { TapeMeasurement } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import { formatRounded } from '../../../lib/tape-format'
import type { CountHit } from '../../../lib/sheet-pointing'

export function SheetCardFrame({
  title,
  sub,
  onClose,
  children,
  testid,
  className,
}: {
  title: ReactNode
  sub?: ReactNode
  onClose: () => void
  children?: ReactNode
  testid: string
  className?: string
}): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  return (
    <section
      role="dialog"
      aria-label={typeof title === 'string' ? title : undefined}
      data-testid={testid}
      data-review-card
      tabIndex={-1}
      className={cn('bg-popover text-popover-foreground pointer-events-auto w-80 max-w-[calc(100vw-1.5rem)] rounded-overlay p-4 shadow-md outline-none', className)}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-section text-foreground" aria-live="polite">{title}</h3>
          {sub && <p className="text-meta text-muted-foreground mt-0.5">{sub}</p>}
        </div>
        <Button type="button" variant="ghost" size="icon" className="-mt-1 -mr-1 size-8 shrink-0 pointer-coarse:size-11" aria-label={t('room.close')} onClick={onClose} data-testid={`${testid}-close`} data-attr="review-card-close">
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      {children}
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
      <div className="mt-4 flex flex-wrap gap-2">
        {onKeep && (
          <Button type="button" variant="secondary" size="sm" disabled={kept || keeping} onClick={onKeep} data-testid="sheet-room-keep" data-attr="review-room-keep" className="gap-1.5">
            {keeping ? <Spinner size="sm" /> : kept ? <Check className="size-3.5" aria-hidden /> : null}
            {kept ? t('room.kept') : t('room.keep')}
          </Button>
        )}
        {onAsk && (
          <Button type="button" variant="secondary" size="sm" onClick={onAsk} data-testid="sheet-room-ask" data-attr="review-room-ask" className="gap-1.5">
            <Sparkles className="size-3.5" aria-hidden />
            {t('room.ask')}
          </Button>
        )}
      </div>
    </SheetCardFrame>
  )
}

export type CountScope = 'sheet' | 'picking' | 'area'

export function CountCard({
  label,
  hits,
  scope,
  scan,
  counting,
  kept,
  onScope,
  onKeepUnsure,
  onRemoveUnsure,
  onKeep,
  onClose,
  suggestions = [],
  onSuggestion,
}: {
  label: string | null
  suggestions?: ReadonlyArray<{ label: string; found: number; kind: string }>
  onSuggestion?: (kind: string) => void
  hits: ReadonlyArray<CountHit & { index: number }>
  scope: CountScope
  scan: boolean
  counting: boolean
  kept: boolean
  onScope: (scope: 'sheet' | 'picking') => void
  onKeepUnsure: (index: number) => void
  onRemoveUnsure: (index: number) => void
  onKeep: (() => void) | null
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  const name = label ?? t('count.symbol')
  if (counting)
    return (
      <SheetCardFrame testid="sheet-count-card" title={t('count.counting')} onClose={onClose}>
        <Spinner size="sm" className="mt-2" />
      </SheetCardFrame>
    )
  if (scope === 'picking')
    return (
      <SheetCardFrame testid="sheet-count-card" title={t('count.pickArea')} sub={t('count.pickAreaHint')} onClose={onClose}>
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => onScope('sheet')} data-testid="sheet-count-cancel-area" data-attr="review-count-cancel-area">
            {t('count.cancel')}
          </Button>
        </div>
      </SheetCardFrame>
    )
  const unsure = hits.filter((hit) => !hit.sure)
  const sure = hits.length - unsure.length
  const title = t(scope === 'area' ? 'count.titleArea' : 'count.titleSheet', { label: name, count: sure })
  const sub = scan ? t('count.scan') : scope === 'area' ? t('count.areaMarked') : t('count.allMarked')
  return (
    <SheetCardFrame testid="sheet-count-card" title={title} sub={sub} onClose={onClose}>
      <div data-testid="sheet-count" data-count={sure} data-unsure={unsure.length} data-scope={scope} />
      {unsure.length > 0 && (
        <ul className="mt-3 space-y-2">
          {unsure.map((hit) => (
            <li key={hit.index} className="flex items-start gap-2.5" data-testid="sheet-count-unsure">
              <span aria-hidden className="border-warning mt-1 size-3.5 shrink-0 rounded-full border-2 border-dashed" />
              <span className="text-meta text-foreground min-w-0 flex-1">{t('count.unsure')}</span>
              <span className="flex shrink-0 gap-1">
                <Button type="button" variant="secondary" size="sm" onClick={() => onKeepUnsure(hit.index)} data-testid="sheet-count-unsure-keep" data-attr="review-count-unsure-keep">
                  {t('count.keepUnsure')}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => onRemoveUnsure(hit.index)} data-testid="sheet-count-unsure-remove" data-attr="review-count-unsure-remove">
                  {t('count.removeUnsure')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {suggestions.length > 0 && onSuggestion && (
        <div className="mt-3" data-testid="sheet-count-suggestions">
          <p className="text-meta text-muted-foreground">{t('count.also')}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {suggestions.map((suggestion) => (
              <Button key={suggestion.kind} type="button" variant="ghost" size="sm" className="bg-muted h-7 rounded-full px-2.5 pointer-coarse:h-11" onClick={() => onSuggestion(suggestion.kind)} data-testid="sheet-count-suggestion" data-attr="review-count-suggestion">
                {t('count.alsoCount', { label: suggestion.label, found: suggestion.found })}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {scope === 'area' ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => onScope('sheet')} data-testid="sheet-count-whole" data-attr="review-count-whole">
            {t('count.wholeSheet')}
          </Button>
        ) : (
          <Button type="button" variant="secondary" size="sm" onClick={() => onScope('picking')} data-testid="sheet-count-area" data-attr="review-count-area">
            {t('count.onlyArea')}
          </Button>
        )}
        {onKeep && (
          <Button type="button" variant="secondary" size="sm" disabled={kept} onClick={onKeep} data-testid="sheet-count-keep" data-attr="review-count-keep" className="gap-1.5">
            {kept && <Check className="size-3.5" aria-hidden />}
            {kept ? t('room.kept') : t('count.keep')}
          </Button>
        )}
      </div>
    </SheetCardFrame>
  )
}
