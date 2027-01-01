import { type FC, useId } from 'react'
import { Check, ChevronDown, ChevronUp, Circle } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { FOCUS_RING, FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { useLayoutStore } from '@/features/layout/store'
import { useMediaQuery } from '@/hooks/use-media-query'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { LEADS_LINE, RoundCalls } from '../WorkList'
import { FileWorkList } from '../FileWorkList'
import { type LinkSelection } from '../../../lib/work-list'
import { BareSourceCard, RECEDED, SourceCard } from '../SourceCard'
import { CitationMarkers } from '../../CitationMarker'
import { SectionLabel } from '@/components/ui/section-label'
import { SPINE_Y, GUTTER, SPINE_X } from './flow-layout'
import { fanName } from './flow-labels'
import {
  FramingData,
  SourceColumnData,
  ColumnSlot,
  FilesData,
  FindingsData,
  RoundData,
} from './flow-node-data'

const Eyebrow: FC<{ children: React.ReactNode }> = ({ children }) => (
  <SectionLabel as="div">{children}</SectionLabel>
)

const SPINE_NODE = 'relative flow-root w-[var(--banner-w)] max-w-full text-left'

const MARK = 20

/* The node on the spine: a 20px ring under the header's status icon, its
   number or glyph in it. The Basis closes the chain as the one filled node. */
const SpineMark: FC<{ children?: React.ReactNode; filled?: boolean }> = ({
  children,
  filled = false,
}) => (
  <span
    aria-hidden="true"
    data-spine-mark=""
    className={cn(
      'absolute flex size-5 items-center justify-center rounded-full text-[11px] leading-none font-medium tabular-nums',
      'transition-colors duration-quick ease-out motion-reduce:transition-none',
      filled
        ? 'bg-foreground text-background'
        : 'bg-desk border-base text-muted-foreground border'
    )}
    style={{ left: SPINE_X - MARK / 2, top: SPINE_Y - MARK / 2 }}
  >
    {children}
  </span>
)

const FramingFlowNode: FC<{ data: FramingData }> = ({ data }) => (
  <div
    aria-label={data.label}
    role="group"
    className={SPINE_NODE}
    style={{ paddingLeft: GUTTER }}
  >
    <SpineMark>?</SpineMark>
    {data.question && <p className="text-foreground text-sm leading-5">{data.question}</p>}
    {data.escalation && (
      <p className={cn('text-warning text-xs leading-5', data.question && 'mt-1.5')}>{data.escalation}</p>
    )}
  </div>
)

const FilesFlowNode: FC<{ data: FilesData }> = ({ data }) => (
  <div className={SPINE_NODE} style={{ paddingLeft: GUTTER }}>
    <SpineMark>{data.step}</SpineMark>
    <span className="sr-only">
      {data.label} · {data.heading}
    </span>
    <FileWorkList works={data.works} className={LEADS_LINE} />
  </div>
)

const RoundFlowNode: FC<{ data: RoundData }> = ({ data }) => {
  const everyDetail = useLayoutStore((s) => s.showTechnicalReasoning)
  return (
  <div className={SPINE_NODE} style={{ paddingLeft: GUTTER }}>
    <SpineMark>{data.step}</SpineMark>
    {data.foldable && (
      <button data-attr="reasoning-round-toggle"
        type="button"
        onClick={data.onToggle}
        aria-expanded={!data.folded}
        aria-label={data.toggleLabel}
        data-testid="reasoning-round-toggle"
        className={cn(
          'absolute inset-0 z-10 cursor-pointer rounded-surface',
          FOCUS_RING_INSET
        )}
      />
    )}
    {data.calls ? (
      <span className="sr-only">
        {data.label} · {data.sub}
      </span>
    ) : (
    <div className="flex items-start justify-between gap-2">
      <Eyebrow>
        <span className="sr-only">{data.label} · </span>
        {data.sub}
      </Eyebrow>
      {data.foldable && (
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'text-muted-foreground duration-quick mt-px size-3.5 shrink-0 transition-transform ease-out motion-reduce:transition-none',
            data.folded && '-rotate-90'
          )}
        />
      )}
    </div>
    )}
    {/* The model's sentence, when it wrote one: it names the intent. A step
        without one loses nothing — its rows say what it did. */}
    {data.text ? <p className={cn('text-foreground text-sm leading-5', !data.calls && 'mt-0.5')}>{data.text}</p> : null}
    {/* A step stored before the action rows (ADR-0132) still names its tools. */}
    {!data.calls && data.actions.length > 0 ? (
      <ul className="text-muted-foreground mt-1 flex flex-wrap text-xs leading-4">
        {data.actions.map((action, i) => (
          <li key={action}>
            {i > 0 && '\u00A0· '}
            {action}
          </li>
        ))}
      </ul>
    ) : null}
    {data.calls ? (
      <RoundCalls
        round={data.calls}
        compact={data.compact}
        linking={data.linking}
        ruled={false}
        leads={!data.text}
        foldable={!data.live && !everyDetail && !data.everyStep}
        opened={data.stepOpen}
        onOpenedChange={data.onStepOpenChange}
      />
    ) : null}
    {/* Folded: the fan collapses to its scent — the count plus the top
        filename(s). Not the query (PF-12), and never a bare count: evidence
        hidden behind a number reads as no evidence. */}
    {data.foldable && data.folded ? (
      <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
        {data.foldSummary}
      </p>
    ) : null}
  </div>
)
}

const SourceColumnFlowNode: FC<{ data: SourceColumnData }> = ({ data }) => {
  const stack = (
    <div role="list" aria-label={data.groupLabel} className="phone:gap-0 flex w-full flex-col gap-2">
      {data.cards.map((slot) => (
        <div
          key={slot.type === 'card' ? slot.fan.key : `fold:${slot.key}`}
          className="phone:border-base phone:[&:not(:last-child)]:border-b flex flex-col"
        >
          {slot.type === 'fold' ? (
            <UncitedFoldCard slot={slot} brief={data.brief} onToggle={() => data.onToggleFold(slot.key)} />
          ) : (
            <FanSlotCard slot={slot} live={data.live} brief={data.brief} onSelect={data.onSelect} />
          )}
        </div>
      ))}
    </div>
  )

  return (
    <div
      className="phone:-mt-2 max-w-full"
      style={{ width: `${data.colW}px` }}
    >
      {stack}
    </div>
  )
}

const FanSlotCard: FC<{
  slot: Extract<ColumnSlot, { type: 'card' }>
  live: boolean
  brief: boolean
  onSelect: (selection: LinkSelection | null) => void
}> = ({ slot, live, brief, onSelect }) => {
  const t = useTranslations(chatCopy)
  const { fan, callIds, link } = slot
  const select =
    callIds.length > 0
      ? () => onSelect(link === 'selected' ? null : { key: fan.key, callIds })
      : undefined
  return fan.card ? (
    <SourceCard
      document={fan.card}
      live={live}
      brief={brief}
      {...(fan.loci ? { loci: fan.loci } : {})}
      {...(link ? { link } : {})}
      {...(select ? { onSelect: select } : {})}
    />
  ) : (
    <BareSourceCard
      name={fan.workspace ? fan.name : fanName(fan, t)}
      {...(fan.workspace ? { workspace: true, title: fan.title, connectorId: fan.connectorId } : {})}
      {...(fan.loci ? { loci: fan.loci } : {})}
    />
  )
}

const UncitedFoldCard: FC<{
  slot: Extract<ColumnSlot, { type: 'fold' }>
  brief: boolean
  onToggle: () => void
}> = ({ slot, brief, onToggle }) => {
  const t = useTranslations(chatCopy)
  const tabId = useId()
  const oneLine = useMediaQuery(PHONE_QUERY, false) || brief
  const U = 'thinking.node.uncited.'
  if (slot.expanded) {
    return (
      <div role="listitem" data-testid="uncited-fold" className="mt-1.5 flex min-w-0">
        <button data-attr="chat-toggle"
          type="button"
          onClick={onToggle}
          aria-expanded
          className={cn(
            'text-muted-foreground duration-snap pointer-fine:hover:text-foreground inline-flex min-h-8 items-center gap-1 rounded-control px-1 text-left text-[13px] leading-[19px] transition-[color,scale] ease-out active:scale-[0.985] motion-reduce:transition-none pointer-coarse:min-h-11',
            FOCUS_RING
          )}
        >
          <ChevronUp aria-hidden="true" className="size-3.5 shrink-0" />
          {t(`${U}hide`)}
        </button>
      </div>
    )
  }
  return (
    <div
      role="listitem"
      data-testid="uncited-fold"
      className={cn(
        'animate-arrive duration-quick flex min-w-0 flex-col transition-opacity ease-out motion-reduce:animate-none motion-reduce:transition-none',
        slot.receded && RECEDED
      )}
    >
      <button data-attr="chat-toggle"
        type="button"
        onClick={onToggle}
        aria-expanded={false}
        aria-describedby={tabId}
        className={cn(
          brief ? 'min-h-10 justify-center py-2 pointer-coarse:min-h-11' : 'min-h-11 py-2.5',
          'duration-snap pointer-fine:hover:bg-hover phone:px-0 flex w-full min-w-0 flex-col rounded-surface px-3 text-left transition-[background-color,scale] ease-out active:scale-[0.985] motion-reduce:transition-none',
          FOCUS_RING
        )}
      >
        <span
          id={tabId}
          aria-hidden="true"
          className={cn('text-muted-foreground text-xs leading-4 font-medium', !oneLine && 'mb-0.5')}
        >
          {t(`${U}${slot.live ? 'pillLive' : 'pill'}`)}
          {oneLine && ` · ${t(`${U}${slot.live ? 'nameLive' : 'name'}`, { count: slot.count })}`}
        </span>
        <span className={cn('text-foreground/80 text-sm leading-5 font-medium', oneLine && 'sr-only')}>
          {t(`${U}${slot.live ? 'nameLive' : 'name'}`, { count: slot.count })}
        </span>
        <span
          className={cn(
            'text-muted-foreground line-clamp-2 text-[13px] leading-[19px] [overflow-wrap:break-word] hyphens-auto [hyphenate-limit-chars:10_4_4]',
            brief && 'sr-only'
          )}
        >
          {slot.names.join(', ')}
        </span>
      </button>
    </div>
  )
}

const FindingsFlowNode: FC<{ data: FindingsData }> = ({ data }) => (
  <div className={SPINE_NODE} style={{ paddingLeft: GUTTER }}>
    <SpineMark filled={!data.pending}>
      <GlyphSwap name={data.pending ? 'pending' : 'done'}>
        {data.pending ? null : <Check className="size-3" strokeWidth={2.5} />}
      </GlyphSwap>
    </SpineMark>
    <Eyebrow>{data.label}</Eyebrow>
    {data.pendingNote && (
      <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{data.pendingNote}</p>
    )}
    {/* What the answer stands on, as two columns that become one on a phone:
        a label on the left, its lines on the right. „Offen“ is set off by its ink and its ring —
        a gap, not an alarm, so no band and no stripe. */}
    {data.basis.length > 0 && (
      <dl
        className={cn(
          'mt-2 grid gap-y-2 text-sm leading-[21px]',
          data.compact ? 'grid-cols-1' : 'grid-cols-[124px_minmax(0,1fr)] gap-x-3'
        )}
      >
        {data.basis.map((group) => (
          <div
            key={group.label}
            data-testid={group.open ? 'basis-open' : 'basis-group'}
            className={cn(
              'col-span-full grid grid-cols-subgrid gap-y-0.5',
              group.open && 'mt-1'
            )}
          >
            <dt
              className={cn(
                data.compact && 'text-[13px] leading-[19px]',
                group.open
                  ? 'text-foreground inline-flex items-start gap-1.5 font-medium'
                  : 'text-muted-foreground'
              )}
            >
              {group.open && (
                <Circle aria-hidden strokeWidth={2.4} className="mt-[5px] size-3 shrink-0" />
              )}
              {group.label}
            </dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">
              {/* A cited line leads with the answer's own marker, so „1“
                  here peeks and opens what „1“ in the prose does. */}
              {group.lines.map((line) => (
                <p
                  key={line.text}
                  className={line.numbers.length > 0 ? 'flex flex-wrap items-baseline gap-x-1.5 gap-y-1 pointer-coarse:py-2' : undefined}
                >
                  {line.numbers.length > 0 && (
                    <CitationMarkers
                      numbers={line.numbers}
                      className="-ml-0.5 max-w-full shrink-0 font-medium tabular-nums"
                    />
                  )}{' '}
                  <span className={line.numbers.length > 0 ? 'min-w-0 grow basis-48' : undefined}>{line.text}</span>
                </p>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    )}
    {data.truncation && (
      <p className="border-base text-muted-foreground mt-1.5 border-t pt-1.5 text-xs leading-relaxed">
        {data.truncation.before}
        {data.truncation.step && (
          <span>{data.truncation.step}</span>
        )}
        {data.truncation.after}
      </p>
    )}
    {data.limits && (
      <div className="border-base mt-1.5 border-t pt-1.5">
        <Eyebrow>{data.limits.label}</Eyebrow>
        {data.limits.lines.map((line) => (
          <p
            key={line.text}
            className={cn(
              'mt-0.5 text-xs leading-relaxed',
              line.warn ? 'text-warning' : 'text-muted-foreground'
            )}
          >
            {line.text}
          </p>
        ))}
      </div>
    )}
  </div>
)

export const nodeTypes = {
  framing: FramingFlowNode,
  round: RoundFlowNode,
  files: FilesFlowNode,
  sourceColumn: SourceColumnFlowNode,
  findings: FindingsFlowNode,
}
