'use client'

import { Fragment, useId, useMemo, useState, type FC } from 'react'
import {
  BookOpen,
  Boxes,
  ChevronDown,
  Circle,
  CircleDashed,
  FolderOpen,
  FolderSearch,
  Globe,
  LayoutGrid,
  Ruler,
  Scale,
  ScanSearch,
  Search,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PagePlaceDialog, placeShelf, useOpenPlace, type PagePlace } from '@/features/knowledge/page-clip'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import type { ActionVerb, StoredAction } from '@/lib/conversations/message-provenance'
import { lookStepGroups } from '../../lib/look-steps'
import { measuredValue, measureStepPlace } from '../../lib/measure-steps'
import {
  allRows,
  isLinked,
  lookGroupRow,
  roundGist,
  type LinkSelection,
  type WorkRound,
  type WorkRow,
} from '../../lib/work-list'
import {
  documentName,
  firstPage,
  workParts,
  workPartsText,
  type WorkParts,
} from '../../lib/work-sentence'
import { LookStrip, STRIP_MAX_HEIGHT, STRIP_WIDTH } from './LookStrip'
import { MeasuredOnPage, MeasureStepRow } from './MeasureStepRow'

const VERB_ICONS: Record<ActionVerb, LucideIcon> = {
  search: Search,
  list: FolderOpen,
  read: BookOpen,
  look: ScanSearch,
  lookup: FolderSearch,
  law: Scale,
  web: Globe,
  model: Boxes,
  workspace: LayoutGrid,
  measure: Ruler,
}

const PLACED_VERBS: ReadonlySet<ActionVerb> = new Set(['read', 'look', 'search', 'measure'])

export function placeOfAction(action: StoredAction): PagePlace | null {
  if (!PLACED_VERBS.has(action.verb)) return null
  if (!action.target) return null
  const base = action.shelf === 'base'
  if (!base && !action.documentId) return null
  const title = documentName(action)
  return {
    document: {
      id: base ? null : (action.documentId ?? null),
      name: action.target,
      ...(title ? { title } : {}),
      shelf: placeShelf(action.shelf),
    },
    page: firstPage(action.pages) ?? 1,
    frame: 'page',
    region: null,
  }
}

export interface RowLinking {
  selection: LinkSelection | null
  onSelect: (selection: LinkSelection | null) => void
  carded?: ReadonlySet<string>
  nameOf?: (target: string) => string | undefined
}

const ICON_INLINE = 'mr-1.5 inline-block align-[-2px]'

const ResultWord: FC<{ parts: WorkParts }> = ({ parts }) => {
  if (!parts.result) return null
  const strong = parts.tone === 'empty' || parts.tone === 'error' || parts.tone === 'incomplete'
  return (
    <span
      data-testid="work-row-result"
      className={cn(
        'tabular-nums',
        strong || parts.tone === 'running' ? 'text-foreground' : 'text-muted-foreground',
        strong && 'font-medium'
      )}
    >
      {parts.tone === 'running' && (
        <span
          aria-hidden
          className={cn(
            ICON_INLINE,
            'bg-foreground animate-caret-breathe size-1.5 rounded-full align-[1px] motion-reduce:animate-none'
          )}
        />
      )}
      {parts.tone === 'interrupted' && (
        <span
          aria-hidden
          className={cn(ICON_INLINE, 'border-muted-foreground size-1.5 rounded-full border align-[1px]')}
        />
      )}
      {parts.tone === 'empty' && (
        <Circle aria-hidden strokeWidth={2.4} className={cn(ICON_INLINE, 'size-3')} />
      )}
      {parts.tone === 'error' && (
        <TriangleAlert aria-hidden strokeWidth={2.4} className={cn(ICON_INLINE, 'size-3')} />
      )}
      {parts.tone === 'incomplete' && (
        <CircleDashed aria-hidden strokeWidth={2.4} className={cn(ICON_INLINE, 'size-3')} />
      )}
      {parts.result}
    </span>
  )
}

const ResultNote: FC<{ parts: WorkParts }> = ({ parts }) => {
  if (!parts.note) return null
  return (
    <span
      data-testid={parts.tone === 'error' ? 'work-row-failed-note' : 'work-row-note'}
      className="text-muted-foreground block"
    >
      {parts.note}
    </span>
  )
}

export const WorkRowView: FC<{
  row: WorkRow
  compact?: boolean
  linking?: RowLinking
  eager?: boolean
}> = ({ row, compact = false, linking, eager }) => {
  const t = useTranslations(chatCopy)
  const { locale } = useLocale()
  const { action } = row
  const measured = useMemo(() => measureStepPlace(action), [action])
  const Icon = VERB_ICONS[action.verb]
  const look = row.looks[0]
  const named = action.target ? linking?.nameOf?.(action.target) : undefined
  const parts = workParts(t, named ? { ...action, title: named } : action, {
    running: row.running,
    ...(row.fold ? { fold: row.fold } : {}),
    ...(look?.where ? { where: look.where } : {}),
    ...(look?.reading ? { reading: look.reading } : {}),
    ...(action.measure ? { measured: measuredValue(action.measure, locale) } : {}),
  })
  const sentence = workPartsText(parts)
  const linkable =
    Boolean(linking) && row.callIds.some((id) => (linking?.carded ? linking.carded.has(id) : true))
  const place = linkable ? null : (measured?.place ?? placeOfAction(action))
  const opening = useOpenPlace(place, { drawsOwn: Boolean(measured) })
  const pressed = linkable && linking ? isLinked(linking.selection, row.callIds) : false
  const times = row.fold ? t('thinking.work.times', { count: row.fold.count }) : ''

  const text = (
    <span className="min-w-0 [overflow-wrap:anywhere] break-words">
      {parts.verb && <span className="text-muted-foreground">{parts.verb} </span>}
      <span className="text-foreground">{parts.object}</span>
      {times && <span className="text-muted-foreground tabular-nums">{`\u00A0${times}`}</span>}
      {parts.detail && (
        <span data-testid="work-row-detail" className="text-muted-foreground block">
          {parts.detail}
        </span>
      )}
      {!compact && <ResultNote parts={parts} />}
    </span>
  )
  const body = (
    <>
      <Icon
        aria-hidden
        strokeWidth={1.8}
        className={cn('text-muted-foreground size-4 shrink-0', compact && 'mt-0.5')}
      />
      {compact ? (
        <span className="flex min-w-0 flex-col">
          {text}
          <ResultWord parts={parts} />
          <ResultNote parts={parts} />
        </span>
      ) : (
        <>
          {text}
          <span className="justify-self-end text-right">
            <ResultWord parts={parts} />
          </span>
        </>
      )}
    </>
  )
  const lineClass = cn(
    '-mx-2 grid w-[calc(100%+1rem)] gap-x-2.5 rounded-control px-2 text-left text-[13px] leading-[19px]',
    compact
      ? 'min-h-11 grid-cols-[16px_minmax(0,1fr)] items-start py-[7px]'
      : 'min-h-10 grid-cols-[16px_minmax(0,1fr)_auto] items-center py-2 pointer-coarse:min-h-11'
  )
  const interactive = cn(
    lineClass,
    'cursor-pointer outline-none transition-[background-color,scale] duration-snap ease-out active:scale-[0.985] motion-reduce:transition-none pointer-fine:hover:bg-hover',
    FOCUS_RING
  )
  const group =
    row.looks.length > 0
      ? { key: row.id, document: row.looks[0].place.document, looks: row.looks }
      : null

  return (
    <li
      data-testid="work-row"
      data-verb={action.verb}
      data-status={parts.tone === 'interrupted' ? 'interrupted' : row.running ? 'running' : action.status}
      data-incomplete={action.incomplete ? true : undefined}
      className="flex min-w-0 flex-col"
    >
      {linkable && linking ? (
        <button data-attr="work-row-link"
          type="button"
          data-testid="work-row-link"
          aria-pressed={pressed}
          aria-label={sentence}
          onClick={() =>
            linking.onSelect(
              pressed && linking.selection?.key === row.id
                ? null
                : { key: row.id, callIds: row.callIds }
            )
          }
          className={cn(interactive, pressed && 'bg-muted')}
        >
          {body}
        </button>
      ) : place ? (
        <>
          <button data-attr="work-row-open"
            type="button"
            data-testid="work-row-open"
            aria-label={t('thinking.work.open', { target: sentence })}
            onClick={opening.open}
            className={interactive}
          >
            {body}
          </button>
          {opening.dialogOpen && (
            <PagePlaceDialog
              place={place}
              open={opening.dialogOpen}
              onOpenChange={opening.setDialogOpen}
              zoomToRegion={Boolean(measured)}
              overlay={
                measured ? (
                  <MeasuredOnPage measured={measured} label={measuredValue(measured.shape, locale)} />
                ) : undefined
              }
            />
          )}
        </>
      ) : (
        <p className={lineClass}>{body}</p>
      )}
      {group && !row.running && (
        <div
          className={cn(
            'mb-2 ml-[26px] flex min-w-0 gap-2.5',
            compact ? 'flex-col items-start' : 'items-end max-sm:flex-col max-sm:items-start'
          )}
        >
          <LookStrip group={group} eager={eager} className="flex max-w-full min-w-0 gap-2 overflow-x-auto" />
          {/* The row already says where; the caption says only what a crop is not. */}
          <span className="text-muted-foreground pb-0.5 text-[13px] leading-[19px]">
            {t('thinking.work.readOff')}
          </span>
        </div>
      )}
      {measured && !row.running && <MeasureStepRow measured={measured} eager={eager} />}
      {(action.verb === 'look' || action.verb === 'measure') && row.running && (
        <div className="mb-2 ml-[26px]">
          <div
            aria-hidden
            data-testid="work-row-look-skeleton"
            className="border-border max-w-full animate-pulse rounded-control border motion-reduce:animate-none"
            style={{ width: STRIP_WIDTH, height: STRIP_MAX_HEIGHT }}
          />
        </div>
      )}
    </li>
  )
}

export const RoundCalls: FC<{
  round: WorkRound
  compact?: boolean
  linking?: RowLinking
  eager?: boolean
  ruled?: boolean
  foldable?: boolean
  opened?: boolean
  onOpenedChange?: (opened: boolean) => void
}> = ({ round, compact, linking, eager, ruled = true, foldable = false, opened: heldOpen, onOpenedChange }) => {
  const t = useTranslations(chatCopy)
  const [showMore, setShowMore] = useState(false)
  const [ownOpened, setOwnOpened] = useState(false)
  const opened = heldOpen ?? ownOpened
  const setOpened = onOpenedChange ?? setOwnOpened
  const listId = useId()
  const strays = useMemo(() => lookStepGroups(round.strayLooks), [round.strayLooks])
  const gist = useMemo(() => roundGist(round), [round])
  const linked = allRows(round).some((row) => isLinked(linking?.selection ?? null, row.callIds))
  const open = !foldable || opened || linked
  const rows = showMore ? [...round.rows, ...round.more] : round.rows
  const allFound = round.more.every((row) => !row.running && row.action.status === 'ok')
  const list = (
    <ul
      id={listId}
      data-testid="work-round"
      data-round={round.round}
      aria-label={t('thinking.work.label')}
      className={cn(
        'relative z-20 flex flex-col',
        foldable ? undefined : ruled ? 'border-base mt-2 border-t pt-1' : 'mt-1'
      )}
    >
      {rows.map((row) => (
        <WorkRowView key={row.id} row={row} compact={compact} linking={linking} eager={eager} />
      ))}
      {round.more.length > 0 && (
        <li className="border-base flex border-t">
          <button data-attr="work-round-more"
            type="button"
            data-testid="work-round-more"
            aria-expanded={showMore}
            onClick={() => setShowMore((value) => !value)}
            className={cn(
              'group text-muted-foreground pointer-fine:hover:text-foreground pointer-fine:hover:bg-hover duration-snap -mx-2 flex min-h-10 w-[calc(100%+1rem)] items-center gap-2.5 rounded-control px-2 text-left text-[13px] outline-none transition-[color,background-color,scale] ease-out active:scale-[0.985] motion-reduce:transition-none pointer-coarse:min-h-11',
              FOCUS_RING
            )}
          >
            <ChevronDown
              aria-hidden
              strokeWidth={1.8}
              className={cn(
                'duration-quick size-4 shrink-0 transition-transform ease-out motion-reduce:transition-none',
                showMore && 'rotate-180'
              )}
            />
            {showMore
              ? t('thinking.work.fewer')
              : t(allFound ? 'thinking.work.moreAllFound' : 'thinking.work.more', {
                  count: round.more.length,
                })}
          </button>
        </li>
      )}
      {strays.map((group) => (
        <WorkRowView
          key={group.key}
          row={lookGroupRow(group)}
          compact={compact}
          linking={linking}
          eager={eager}
        />
      ))}
    </ul>
  )
  if (!foldable) return list
  return (
    <div
      className={cn(
        'relative z-20 flex flex-col',
        ruled ? 'border-base mt-2 border-t pt-1' : 'mt-1'
      )}
    >
      <button
        data-attr="work-round-gist"
        type="button"
        data-testid="work-round-gist"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          if (open && linked) linking?.onSelect(null)
          setOpened(!open)
        }}
        className={cn(
          'text-muted-foreground pointer-fine:hover:text-foreground pointer-fine:hover:bg-hover duration-snap rounded-control -mx-2 flex min-h-10 w-[calc(100%+1rem)] items-center gap-2.5 px-2 text-left text-[13px] leading-[19px] transition-[color,background-color,scale] ease-out outline-none active:scale-[0.985] motion-reduce:transition-none pointer-coarse:min-h-11',
          FOCUS_RING
        )}
      >
        <span aria-hidden className="flex shrink-0 items-center gap-1">
          {gist.verbs.slice(0, 3).map((verb) => {
            const Icon = VERB_ICONS[verb]
            return <Icon key={verb} strokeWidth={1.8} className="size-3.5" />
          })}
        </span>
        <span className="min-w-0">
          {t('thinking.work.gist', { count: gist.calls })}
          {[
            gist.misses > 0 && t('thinking.work.gistMisses', { count: gist.misses }),
            gist.failed > 0 && t('thinking.work.gistFailed', { count: gist.failed }),
          ]
            .filter((clause) => clause !== false)
            .map((clause) => (
              <Fragment key={clause}>
                {'\u00A0· '}
                <span className="text-foreground">{clause}</span>
              </Fragment>
            ))}
        </span>
        <ChevronDown
          aria-hidden
          strokeWidth={1.8}
          className={cn(
            'duration-quick size-4 shrink-0 transition-transform ease-out motion-reduce:transition-none',
            open && 'rotate-180'
          )}
        />
      </button>
      {open && list}
    </div>
  )
}
