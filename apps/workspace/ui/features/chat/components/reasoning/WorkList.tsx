'use client'

import { Fragment, useId, useMemo, useRef, useState, type FC, type Ref } from 'react'
import {
  ChevronDown,
  Circle,
  CircleDashed,
  TriangleAlert,
} from 'lucide-react'
import { toast } from 'sonner'
import { WhileOpen } from '@/components/ui/while-open'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { Skeleton } from '@/components/ui/skeleton'
import { useOpenDocument } from '@/features/documents/chat-card-parts'
import {
  PagePlaceDialog,
  draftPreviewKind,
  placeShelf,
  useOpenPlace,
  type PagePlace,
} from '@/features/knowledge/page-clip'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import type { ActionVerb, StoredAction } from '@/lib/conversations/message-provenance'
import { lookStepGroups, type LookStepGroup } from '../../lib/look-steps'
import { measuredValue, measureStepPlace } from '../../lib/measure-steps'
import {
  allRows,
  isLinked,
  lookGroupRow,
  plainlyFailed,
  roundGist,
  type LinkSelection,
  type WorkRound,
  type WorkRow,
} from '../../lib/work-list'
import { draftLinkPath } from '../../lib/draft-links'
import { failedSentence, failedWords } from '../../lib/failed-steps'
import { pageOfStep } from '../../lib/workspace-operations'
import { useChatStore } from '../../store'
import {
  documentName,
  firstPage,
  workParts,
  workPartsText,
  type WorkParts,
} from '../../lib/work-sentence'
import { LookStrip, STRIP_MAX_HEIGHT, STRIP_WIDTH } from './LookStrip'
import { MeasuredOnPage, MeasureStepRow } from './MeasureStepRow'
import { StepIcon } from './StepIcon'

const PLACED_VERBS: ReadonlySet<ActionVerb> = new Set(['read', 'look', 'search', 'measure'])

const MAX_DRAFT_PAGES = 6

const placeOfDraft = (action: StoredAction, conversationId: string | undefined): PagePlace | null => {
  const path = action.verb === 'look' && action.target ? draftLinkPath(action.target) : null
  if (!path || !conversationId || !draftPreviewKind(path)) return null
  return {
    document: { id: conversationId, name: path, title: documentName(action), shelf: 'draft' },
    page: firstPage(action.pages) ?? 1,
    frame: 'page',
    region: null,
  }
}

export function draftLooks(id: string, action: StoredAction, place: PagePlace | null): LookStepGroup | null {
  if (place?.document.shelf !== 'draft') return null
  const [first = 1, last = first] = (action.pages?.match(/\d+/g) ?? []).map(Number)
  const count = Math.min(Math.max(1, last - first + 1), MAX_DRAFT_PAGES)
  const looks = Array.from({ length: count }, (_, index) => ({
    id: `${id}:${first + index}`,
    place: { ...place, page: first + index },
  }))
  return { key: id, document: place.document, looks }
}

export function placeOfAction(action: StoredAction, conversationId?: string): PagePlace | null {
  if (!PLACED_VERBS.has(action.verb)) return null
  if (!action.target) return null
  const draft = placeOfDraft(action, conversationId)
  if (draft) return draft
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
  ref?: Ref<HTMLLIElement>
}> = ({ row, compact = false, linking, eager, ref }) => {
  const line = useRef<HTMLDivElement>(null)
  useHeightGlide(line, row.running)
  const t = useTranslations(chatCopy)
  const { locale } = useLocale()
  const { action } = row
  const conversationId = useChatStore((s) => s.currentConversation?.id)
  const measured = useMemo(() => measureStepPlace(action), [action])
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
  const place = linkable ? null : (measured?.place ?? placeOfAction(action, conversationId))
  const opening = useOpenPlace(place, { drawsOwn: Boolean(measured) })
  const pageId = linkable || row.running ? null : pageOfStep(action)
  const openPage = useOpenDocument({
    onGone: () => toast.error(t('cards.page.gone')),
    onUnread: () => toast.error(t('cards.page.unread')),
  })
  const pressed = linkable && linking ? isLinked(linking.selection, row.callIds) : false
  const times = parts.times ? t('thinking.work.times', { count: parts.times }) : ''

  const text = (
    <span className="min-w-0 [overflow-wrap:anywhere] break-words">
      {parts.verb && <span className="text-muted-foreground">{parts.verb} </span>}
      <span className="text-foreground">{parts.object}</span>
      {times && <span className="text-muted-foreground tabular-nums">{`\u00A0${times}`}</span>}
      {compact && parts.result && (
        <>
          <span className="text-muted-foreground">{' · '}</span>
          <ResultWord parts={parts} />
        </>
      )}
      {parts.detail && (
        <span data-testid="work-row-detail" className="text-muted-foreground line-clamp-2">
          {parts.detail}
        </span>
      )}
      <ResultNote parts={parts} />
    </span>
  )
  const body = (
    <>
      <StepIcon action={action} className="mt-0.5 size-4" />
      {text}
      {!compact && (
        <span className="justify-self-end text-right">
          <ResultWord parts={parts} />
        </span>
      )}
    </>
  )
  const lineClass = cn(
    '-mx-2 grid w-[calc(100%+1rem)] gap-x-2.5 rounded-control px-2 text-left text-[13px] leading-[19px]',
    compact
      ? 'grid-cols-[16px_minmax(0,1fr)] items-start py-[7px]'
      : 'min-h-10 grid-cols-[16px_minmax(0,1fr)_auto] items-start py-[10.5px] pointer-coarse:min-h-11 pointer-coarse:py-[12.5px]'
  )
  const interactive = cn(
    lineClass,
    compact && 'min-h-11',
    'cursor-pointer transition-[background-color,scale] duration-snap ease-out active:scale-[0.985] motion-reduce:transition-none pointer-fine:hover:bg-hover',
    FOCUS_RING
  )
  const group =
    row.looks.length > 0
      ? { key: row.id, document: row.looks[0].place.document, looks: row.looks }
      : action.status === 'ok'
        ? draftLooks(row.id, action, place)
        : null

  return (
    <li
      ref={ref}
      data-testid="work-row"
      data-verb={action.verb}
      data-status={parts.tone === 'interrupted' ? 'interrupted' : row.running ? 'running' : action.status}
      data-incomplete={action.incomplete ? true : undefined}
      className="min-w-0"
    >
      <div ref={line} className="flex min-w-0 flex-col">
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
        ) : pageId ? (
          <button data-attr="work-row-open"
            type="button"
            data-testid="work-row-open"
            aria-label={t('thinking.work.open', { target: sentence })}
            onClick={() => openPage(pageId)}
            className={interactive}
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
            <WhileOpen value={opening.dialogOpen}>
              {(_, open) => (
                <PagePlaceDialog
                  place={place}
                  open={open}
                  onOpenChange={opening.setDialogOpen}
                  zoomToRegion={Boolean(measured)}
                  overlay={
                    measured ? (
                      <MeasuredOnPage measured={measured} label={measuredValue(measured.shape, locale)} />
                    ) : undefined
                  }
                />
              )}
            </WhileOpen>
          </>
        ) : (
          <p className={lineClass}>{body}</p>
        )}
        {group && !row.running && (
          <div
            className={cn(
              'mb-2 ml-[26px] flex min-w-0 gap-2.5',
              compact || group.document.shelf === 'draft' ? 'flex-col items-start gap-1' : 'items-end max-sm:flex-col max-sm:items-start'
            )}
          >
            <LookStrip group={group} eager={eager} className="flex max-w-full min-w-0 gap-2 overflow-x-auto" />
            {/* The row already says where; the caption says only what a crop is not. */}
            <span className="text-muted-foreground pb-0.5 text-[13px] leading-[19px]">
              {t(group.document.shelf === 'draft' ? 'thinking.work.currentDraft' : 'thinking.work.readOff')}
            </span>
          </div>
        )}
        {measured && !row.running && <MeasureStepRow measured={measured} eager={eager} />}
        {(action.verb === 'look' || action.verb === 'measure') && row.running && (
          <div className="mb-2 ml-[26px]">
            <Skeleton
              aria-hidden
              data-testid="work-row-look-skeleton"
              className="max-w-full"
              style={{ width: STRIP_WIDTH, height: STRIP_MAX_HEIGHT }}
            />
          </div>
        )}
      </div>
    </li>
  )
}

const namedAction = (row: WorkRow, linking?: RowLinking): StoredAction => {
  const title = row.action.target ? linking?.nameOf?.(row.action.target) : undefined
  return title ? { ...row.action, title } : row.action
}

const rowHead = (t: Translator, row: WorkRow, linking?: RowLinking): string => {
  const parts = workParts(t, namedAction(row, linking), row.fold ? { fold: row.fold } : {})
  return [parts.verb, parts.object].filter(Boolean).join(' ')
}

/** Lifts a first line of 40 px (44 on touch), or a compact one, onto the ring beside it. */
export const LEADS_LINE = '-mt-2.5 pointer-coarse:-mt-3'
const LEADS_COMPACT = '-mt-[6.5px]'

export const RoundCalls: FC<{
  round: WorkRound
  compact?: boolean
  linking?: RowLinking
  eager?: boolean
  ruled?: boolean
  foldable?: boolean
  opened?: boolean
  onOpenedChange?: (opened: boolean) => void
  leads?: boolean
}> = ({ round, compact, linking, eager, ruled = true, foldable: folds = false, opened: heldOpen, onOpenedChange, leads = false }) => {
  const t = useTranslations(chatCopy)
  const [showMore, setShowMore] = useState(false)
  const [ownOpened, setOwnOpened] = useState(false)
  const opened = heldOpen ?? ownOpened
  const setOpened = onOpenedChange ?? setOwnOpened
  const listId = useId()
  const rowsRef = useRef<HTMLUListElement>(null)
  useHeightGlide(rowsRef, showMore)
  const strays = useMemo(() => lookStepGroups(round.strayLooks), [round.strayLooks])
  const gist = useMemo(() => roundGist(round), [round])
  const foldable = folds && gist.calls > 1
  useSwapFade(rowsRef, foldable)
  const top = !leads ? 'mt-1' : compact && !foldable ? LEADS_COMPACT : LEADS_LINE
  const failedLead = leads ? allRows(round).find(plainlyFailed) : undefined
  const lead = failedLead ?? round.rows[0]
  const others = gist.calls - (lead?.fold?.count ?? 1)
  const linked = allRows(round).some((row) => isLinked(linking?.selection ?? null, row.callIds))
  const open = !foldable || opened || linked
  const rows = showMore ? [...round.rows, ...round.more] : round.rows
  const allFound = round.more.every((row) => !row.running && row.action.status === 'ok')
  const list = (
    <ul
      ref={rowsRef}
      id={listId}
      data-testid="work-round"
      data-round={round.round}
      aria-label={t('thinking.work.label')}
      className={cn(
        'relative z-20 flex flex-col',
        foldable ? undefined : ruled ? 'border-base mt-2 border-t pt-1' : top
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
              'group text-muted-foreground pointer-fine:hover:text-foreground pointer-fine:hover:bg-hover duration-snap -mx-2 flex min-h-10 w-[calc(100%+1rem)] items-center gap-2.5 rounded-control px-2 text-left text-[13px] transition-[color,background-color,scale] ease-out active:scale-[0.985] motion-reduce:transition-none pointer-coarse:min-h-11',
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
    <Collapsible
      data-opens-in-view
      open={open}
      className={cn(
        'relative z-20 flex flex-col',
        ruled ? 'border-base mt-2 border-t pt-1' : top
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
          'text-muted-foreground pointer-fine:hover:text-foreground pointer-fine:hover:bg-hover duration-snap rounded-control -mx-2 flex min-h-10 w-[calc(100%+1rem)] items-center gap-2.5 px-2 text-left text-[13px] leading-[19px] transition-[color,background-color,scale] ease-out active:scale-[0.985] motion-reduce:transition-none pointer-coarse:min-h-11',
          FOCUS_RING
        )}
      >
        <span aria-hidden className="flex shrink-0 items-center gap-1">
          {gist.marks.slice(0, 3).map((action) => (
            <StepIcon key={`${action.verb}:${action.connectorId ?? action.target ?? ''}`} action={action} className="size-3.5" />
          ))}
        </span>
        <span className="min-w-0">
          {leads && lead ? (
            <>
              <span className="text-foreground">{failedLead ? failedSentence(t, namedAction(failedLead, linking)) : rowHead(t, lead, linking)}</span>
              {others > 0 && `\u00A0· ${t('thinking.work.gistMore', { count: others })}`}
            </>
          ) : (
            t('thinking.work.gist', { count: gist.calls })
          )}
          {[
            gist.misses > 0 && t('thinking.work.gistMisses', { count: gist.misses }),
            gist.failed > (failedLead ? 1 : 0) && failedWords(t, gist.failedBy).full,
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
      <CollapsibleContent>{list}</CollapsibleContent>
    </Collapsible>
  )
}
