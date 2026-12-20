'use client'

import { useId, useState, type JSX, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, Info, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Toggle, toggleVariants } from '@/components/ui/toggle'
import { useTranslations } from '@/i18n'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import { cn } from '@/lib/utils'
import { counted, toCheck, type ShownHit } from '../../../lib/sheet-pointing'
import { SheetCardFrame } from './sheet-cards'

export type CountPhase = 'asking' | 'counting' | 'picking' | 'failed' | 'refused' | 'unread' | 'counted'
export type CountHow = 'symbol' | 'words'

export interface CountKind {
  kind: string
  label: string
  found: number
}

export interface CountKinds {
  reading: boolean
  shown: readonly CountKind[]
  current: string | null
  onPick: (kind: string) => void
}

export interface CountNotes {
  exampleInLegend: boolean
  notLookedAt: number
  leftOut: number
  unread: number
}

export interface CountCardProps {
  phase: CountPhase
  label: string
  how: CountHow
  hits: readonly ShownHit[]
  places: number
  scope: 'sheet' | 'area'
  scan: boolean
  partial: boolean
  kept: boolean
  current: number | null
  kinds?: CountKinds
  findings?: ReactNode
  notes?: CountNotes
  onStep: (index: number) => void
  onFocusHit: (index: number | null) => void
  onDecide: (index: number, count: boolean) => void
  onScope: (scope: 'sheet' | 'picking' | 'cancel') => void
  onAsk: (words: string) => void
  onAnother: () => void
  onRetry: () => void
  onKeep: (() => void) | null
  onClose: () => void
  compact?: boolean
}

const SECTION = 'border-border mt-3 border-t pt-3'
const KINDS_AT_FIRST = 8

function PageKinds({ kinds }: { kinds?: CountKinds }): JSX.Element | null {
  const t = useTranslations(sheetReviewCopy)
  const [all, setAll] = useState(false)
  const titleId = useId()
  if (!kinds) return null
  const { reading, current, onPick } = kinds
  const shown = kinds.shown.filter((each) => each.kind.trim().toLowerCase() !== 'other' && (each.found > 0 || each.kind === current))
  if (shown.length === 0)
    return reading ? (
      <p className="text-meta text-muted-foreground mt-3 flex items-center gap-1.5" role="status" data-testid="sheet-count-kinds-reading">
        <Spinner size="sm" />
        {t('count.kinds.reading')}
      </p>
    ) : null
  const first = shown.slice(0, KINDS_AT_FIRST)
  const visible = all ? shown : first.concat(shown.filter((each, at) => at >= KINDS_AT_FIRST && each.kind === current))
  const more = shown.length - visible.length
  return (
    <div className="mt-3" role="group" aria-labelledby={titleId} data-testid="sheet-count-kinds">
      <p id={titleId} className="text-meta text-muted-foreground">
        {t('count.kinds.title')}
      </p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {visible.map((each) => (
          <Toggle
            key={each.kind}
            variant="chip"
            size="sm"
            className="max-w-full"
            pressed={each.kind === current}
            onPressedChange={() => {
              if (each.kind !== current) onPick(each.kind)
            }}
            data-testid="sheet-count-kind"
            data-kind={each.kind}
            data-attr="review-count-kind"
          >
            <Check className="hidden size-3.5 in-data-[state=on]:block" aria-hidden />
            <span className="min-w-0 truncate">{each.label}</span>
            <span className="text-muted-foreground tabular-nums">{each.found}</span>
          </Toggle>
        ))}
        {more > 0 && (
          <button
            type="button"
            className={toggleVariants({ variant: 'chip', size: 'sm', className: 'text-muted-foreground tabular-nums' })}
            aria-expanded={false}
            aria-label={t('count.kinds.more', { count: more })}
            onClick={() => setAll(true)}
            data-testid="sheet-count-kinds-more"
            data-attr="review-count-kinds-more"
          >
            +{more}
          </button>
        )}
      </div>
    </div>
  )
}
const QUIET = 'text-muted-foreground hover:text-foreground h-7 px-2 font-normal pointer-coarse:h-11'

function PlaceNumber({ place, className }: { place: number; className?: string }): JSX.Element {
  return (
    <span
      aria-hidden
      className={cn('bg-foreground text-background inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[3px] px-1 text-[11px] leading-none font-medium tabular-nums', className)}
    >
      {place}
    </span>
  )
}

function AskForm({ area, kinds, onAsk }: { area: boolean; kinds?: CountKinds; onAsk: (words: string) => void }): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  const [words, setWords] = useState('')
  const said = words.trim()
  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (said) onAsk(said)
      }}
    >
      <div className="flex gap-2">
        <Input
          autoFocus
          value={words}
          maxLength={60}
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={t('count.ask.placeholder')}
          aria-label={t('count.ask.label')}
          data-testid="sheet-count-words"
          className="h-8 min-w-0 flex-1"
          onChange={(event) => setWords(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={!said} data-testid="sheet-count-words-submit" data-attr="review-count-words">
          {t('count.ask.submit')}
        </Button>
      </div>
      <PageKinds kinds={kinds} />
      <p className="text-meta text-muted-foreground mt-3">{t(area ? 'count.ask.hintArea' : 'count.ask.hint')}</p>
    </form>
  )
}

function Retry({ onRetry, onAnother }: { onRetry: () => void; onAnother: () => void }): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <Button type="button" variant="secondary" size="sm" className="gap-1.5" onClick={onRetry} data-testid="sheet-count-retry" data-attr="review-count-retry">
        <RotateCcw className="size-3.5" aria-hidden />
        {t('count.retry')}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onAnother} data-testid="sheet-count-another" data-attr="review-count-another">
        {t('count.other')}
      </Button>
    </div>
  )
}

function Notes({ notes, onRetry, onPickArea }: { notes?: CountNotes; onRetry: () => void; onPickArea: () => void }): JSX.Element | null {
  const t = useTranslations(sheetReviewCopy)
  if (!notes || (!notes.exampleInLegend && !notes.notLookedAt && !notes.leftOut && !notes.unread)) return null
  return (
    <div className="text-meta mt-2 space-y-1.5" data-testid="sheet-count-notes">
      {notes.exampleInLegend && (
        <p className="text-muted-foreground flex items-start gap-1.5" data-testid="sheet-count-legend">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">{t('count.exampleInLegend')}</span>
        </p>
      )}
      {notes.notLookedAt > 0 && (
        <p className="text-foreground flex items-start gap-1.5" data-testid="sheet-count-not-looked-at">
          <CircleHelp className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            {t('count.notLookedAt', { count: notes.notLookedAt })}{' '}
            <Button type="button" variant="inline" onClick={onRetry} data-testid="sheet-count-retry">
              {t('count.retry')}
            </Button>
          </span>
        </p>
      )}
      {notes.unread > 0 && (
        <p className="text-foreground flex items-start gap-1.5" data-testid="sheet-count-unread-areas">
          <CircleHelp className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            {t('count.unreadAreas', { count: notes.unread })}{' '}
            <Button type="button" variant="inline" onClick={onPickArea} data-testid="sheet-count-unread-area">
              {t('count.pickArea')}
            </Button>
          </span>
        </p>
      )}
      {notes.leftOut > 0 && (
        <p className="text-foreground flex items-start gap-1.5" data-testid="sheet-count-left-out">
          <CircleHelp className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            {t('count.leftOut', { count: notes.leftOut })}{' '}
            <Button type="button" variant="inline" onClick={onPickArea} data-testid="sheet-count-left-out-area">
              {t('count.pickArea')}
            </Button>
          </span>
        </p>
      )}
    </div>
  )
}

function StepThrough({
  open,
  total,
  current,
  onStep,
  onFocusHit,
  onDecide,
}: {
  open: readonly ShownHit[]
  total: number
  current: number | null
  onStep: (index: number) => void
  onFocusHit: (index: number | null) => void
  onDecide: (index: number, count: boolean) => void
}): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  const at = Math.max(0, open.findIndex((hit) => hit.index === current))
  const hit = open[at]
  const go = (step: number) => onStep(open[(at + step + open.length) % open.length].index)
  return (
    <div className={SECTION} data-testid="sheet-count-check" data-open={open.length}>
      <p className="text-meta text-foreground flex items-center gap-1.5 font-medium">
        <CircleHelp className="text-warning size-3.5 shrink-0" aria-hidden />
        {t('count.toCheck', { count: open.length })}
      </p>
      <div
        className="bg-desk mt-2 rounded-control p-2.5"
        data-testid="sheet-count-step"
        data-index={hit.index}
        data-place={hit.place ?? undefined}
        onPointerEnter={() => onFocusHit(hit.index)}
        onPointerLeave={() => onFocusHit(null)}
        onFocus={() => onFocusHit(hit.index)}
        onBlur={() => onFocusHit(null)}
      >
        <div className="flex items-center gap-2">
          <PlaceNumber place={hit.place ?? at + 1} />
          <span className="text-meta text-foreground min-w-0 flex-1 tabular-nums" aria-live="polite">
            {t('count.place', { place: hit.place ?? at + 1, total })}
          </span>
          {open.length > 1 && (
            <span className="-my-1 -mr-1 flex shrink-0">
              <Button type="button" variant="ghost" size="icon" className="size-7 pointer-coarse:size-11" aria-label={t('count.previous')} onClick={() => go(-1)} data-testid="sheet-count-previous">
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-7 pointer-coarse:size-11" aria-label={t('count.next')} onClick={() => go(1)} data-testid="sheet-count-next">
                <ChevronRight className="size-4" aria-hidden />
              </Button>
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-meta text-muted-foreground mr-auto">{t('count.question')}</span>
          <span className="flex gap-1.5">
            <Button type="button" variant="secondary" size="sm" onClick={() => onDecide(hit.index, true)} data-testid="sheet-count-unsure-keep" data-attr="review-count-unsure-keep">
              {t('count.keepUnsure')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => onDecide(hit.index, false)} data-testid="sheet-count-unsure-remove" data-attr="review-count-unsure-remove">
              {t('count.removeUnsure')}
            </Button>
          </span>
        </div>
      </div>
    </div>
  )
}

export function CountCard(props: CountCardProps): JSX.Element {
  const { phase, label, how, hits, places, scope, scan, partial, kept, current, kinds, findings, onScope, onAsk, onAnother, onRetry, onKeep, onClose, compact = false } = props
  const t = useTranslations(sheetReviewCopy)
  const [expanded, setExpanded] = useState(false)
  const frame = (title: string, sub: ReactNode, body: ReactNode) => (
    <SheetCardFrame testid="sheet-count-card" title={title} sub={sub} onClose={onClose} onCollapse={compact && phase === 'counted' ? () => setExpanded(false) : undefined} phase={phase}>
      {body}
    </SheetCardFrame>
  )
  if (phase === 'asking') return frame(t('count.ask.title'), null, <AskForm area={scope === 'area'} kinds={kinds} onAsk={onAsk} />)
  if (phase === 'counting') return frame(t('count.counting'), null, <Spinner size="sm" className="mt-2" />)
  if (phase === 'picking')
    return frame(
      t('count.pickArea'),
      t('count.pickAreaHint'),
      <div className="mt-4 flex gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => onScope('cancel')} data-testid="sheet-count-cancel-area" data-attr="review-count-cancel-area">
          {t('count.cancel')}
        </Button>
      </div>
    )
  if (phase === 'failed') return frame(t('count.failed'), t('count.failedHint'), <Retry onRetry={onRetry} onAnother={onAnother} />)
  if (phase === 'refused') return frame(t('count.noNumber'), t('count.noNumberHint'), <Retry onRetry={onRetry} onAnother={onAnother} />)
  if (phase === 'unread') return frame(t('count.unread'), t('count.unreadHint'), <Retry onRetry={onRetry} onAnother={onAnother} />)

  const sure = counted(hits)
  const open = toCheck(hits)
  const area = scope === 'area'
  const none = sure.length === 0 && open.length === 0
  const only = how === 'symbol' && sure.length === 1 && open.length === 0
  const line = none
    ? t(area ? 'count.noneArea' : 'count.none')
    : only
      ? t(area ? 'count.onlyThisArea' : 'count.onlyThis')
      : scan
        ? t('count.scan')
        : t(area ? (how === 'symbol' ? 'count.areaBySymbol' : 'count.areaByWords') : how === 'symbol' ? 'count.bySymbol' : 'count.byWords')
  const tally = <div data-testid="sheet-count" data-count={sure.length} data-unsure={open.length} data-scope={scope} data-how={how} />
  if (compact && !expanded)
    return (
      <CountBar label={label} count={sure.length} line={line} missing={partial || Boolean(props.notes && (props.notes.notLookedAt > 0 || props.notes.leftOut > 0 || props.notes.unread > 0))} open={open} total={places} current={current} onExpand={() => setExpanded(true)} onClose={onClose} onDecide={props.onDecide}>
        {tally}
      </CountBar>
    )
  const keeps = Boolean(onKeep) && sure.length > 0
  return frame(
    label,
    null,
    <>
      {tally}
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-foreground text-2xl font-medium tabular-nums" data-testid="sheet-count-number">
          {sure.length}
        </span>
        <span className="text-meta text-muted-foreground">{t(area ? 'count.inArea' : 'count.onSheet')}</span>
      </div>
      <p className="text-meta text-muted-foreground mt-1" data-testid="sheet-count-line">
        {line}
        {none && ` ${t('count.noneHint')}`}
      </p>
      <PageKinds kinds={kinds} />
      {partial && (
        <p className="text-meta text-foreground mt-2 flex items-start gap-1.5" data-testid="sheet-count-partial">
          <CircleHelp className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            {t('count.unreadSome')}{' '}
            <Button type="button" variant="inline" onClick={onRetry} data-testid="sheet-count-retry">
              {t('count.retry')}
            </Button>
          </span>
        </p>
      )}
      <Notes notes={props.notes} onRetry={onRetry} onPickArea={() => onScope('picking')} />
      {open.length > 0 ? (
        <StepThrough open={open} total={places} current={current} onStep={props.onStep} onFocusHit={props.onFocusHit} onDecide={props.onDecide} />
      ) : places > 0 ? (
        <p className={cn(SECTION, 'text-meta text-muted-foreground flex items-center gap-1.5')} data-testid="sheet-count-checked">
          <Check className="size-3.5 shrink-0" aria-hidden />
          {t('count.checked')}
        </p>
      ) : null}
      {keeps && (
        <div className={cn(SECTION, 'flex flex-wrap items-center gap-2')}>
          <Button type="button" size="sm" disabled={kept} onClick={onKeep ?? undefined} data-testid="sheet-count-keep" data-attr="review-count-keep" className="gap-1.5">
            {kept && <Check className="size-3.5" aria-hidden />}
            {kept ? t('room.kept') : t('count.keep')}
          </Button>
          {findings}
        </div>
      )}
      <div className={cn(keeps ? 'mt-2' : SECTION, '-mx-2 flex flex-wrap items-center justify-between gap-x-2')}>
        {area ? (
          <Button type="button" variant="ghost" size="sm" className={QUIET} onClick={() => onScope('sheet')} data-testid="sheet-count-whole" data-attr="review-count-whole">
            {t('count.wholeSheet')}
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" className={QUIET} onClick={() => onScope('picking')} data-testid="sheet-count-area" data-attr="review-count-area">
            {t('count.onlyArea')}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" className={QUIET} onClick={onAnother} data-testid="sheet-count-another" data-attr="review-count-another">
          {t('count.other')}
        </Button>
      </div>
    </>
  )
}

function CountBar({
  label,
  count,
  line,
  missing,
  open,
  total,
  current,
  onExpand,
  onClose,
  onDecide,
  children,
}: {
  label: string
  count: number
  line: string
  missing: boolean
  open: readonly ShownHit[]
  total: number
  current: number | null
  onExpand: () => void
  onClose: () => void
  onDecide: (index: number, count: boolean) => void
  children: ReactNode
}): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  const at = Math.max(0, open.findIndex((hit) => hit.index === current))
  const hit = open[at] ?? null
  return (
    <section role="dialog" aria-label={label} data-testid="sheet-count-card" data-review-card data-phase="counted" data-compact className="bg-popover text-popover-foreground pointer-events-auto w-full rounded-overlay px-3 py-2 shadow-md">
      {children}
      <div className="flex items-center gap-1">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 rounded-control py-1 text-left outline-none focus-visible:ring-2 pointer-coarse:min-h-11" aria-expanded={false} onClick={onExpand} data-testid="sheet-count-expand" data-attr="review-count-expand">
          <span className="text-section text-foreground truncate">{label}</span>
          <span className="text-foreground text-lg leading-none font-medium tabular-nums" data-testid="sheet-count-number">
            {count}
          </span>
          {missing && (
            <span className="text-meta text-warning shrink-0" data-testid="sheet-count-missing">
              · {t('count.mayMiss')}
            </span>
          )}
          {!hit && !missing && <span className="text-meta text-muted-foreground min-w-0 truncate" data-testid="sheet-count-line">{line}</span>}
          <ChevronUp className="text-muted-foreground ml-auto size-4 shrink-0" aria-hidden />
        </button>
        <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0 pointer-coarse:size-11" aria-label={t('room.close')} onClick={onClose} data-testid="sheet-count-card-close" data-attr="review-card-close">
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      {hit && (
        <div className="border-border flex items-center gap-2 border-t pt-2 pb-0.5" data-testid="sheet-count-step" data-index={hit.index} data-place={hit.place ?? undefined}>
          <PlaceNumber place={hit.place ?? at + 1} />
          <span className="text-meta text-foreground min-w-0 flex-1 truncate tabular-nums" aria-live="polite">
            {t('count.place', { place: hit.place ?? at + 1, total })}
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={() => onDecide(hit.index, true)} data-testid="sheet-count-unsure-keep" data-attr="review-count-unsure-keep">
            {t('count.keepUnsure')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onDecide(hit.index, false)} data-testid="sheet-count-unsure-remove" data-attr="review-count-unsure-remove">
            {t('count.removeUnsure')}
          </Button>
        </div>
      )}
    </section>
  )
}
