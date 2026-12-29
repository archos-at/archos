'use client'

import { memo, useEffect, useRef, useState, type ComponentProps, type JSX, type ReactNode, type Ref } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { useHeightGlide } from '@/components/motion/height-glide'
import { PresentRows } from '@/components/motion/presence-list'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { useMediaQuery } from '@/hooks/use-media-query'
import { ArrowDown, CheckCheck, ChevronRight, Clock, CornerUpLeft, MousePointerClick, TriangleAlert } from 'lucide-react'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { reviewMeetingsCopy } from '@/i18n/namespaces/review-meetings'
import { formatShortDay, localCalendarDay } from '@/lib/format'
import { isLive, isMeasurement, isOverdue, type AnnotationView } from '@/lib/annotations/types'
import { closedSince } from '@/lib/review-meetings/minutes'
import type { MeetingRecordView } from '@/lib/review-meetings/wire'
import { isGuestId } from '@/lib/drawing-reviews/wire'
import { cn } from '@/lib/utils'
import type { BallKey, DocumentReview } from '../../hooks/use-document-review'
import { ballCount, hasNoted, roleOf, type BallGroup, type BallPerson } from '../../lib/review-balls'
import { typing } from '@/components/ui/typing-target'
import { BallRowContent, ballRowClassName } from './ball-row'
import { ReviewPanelHead, SinceLastVisit } from './review-panel-head'
import { ReviewPanelFoot, type ReviewMeetingActions } from './review-panel-foot'
import { RESPONSE_BLOCK_ID, ReviewResponseBlock } from './review-response'
import { ChangeGroups, GROUP_CHANGES_FROM, NoteAll } from './note-all'
import { carriedOf, ChangesInPanel, lensOf } from './revision-changes/in-panel'
import { AlsoWaitingRow } from './revision-changes/also-waiting'
import type { BulkBy } from '@/lib/drawing-reviews/changes-wire'
import type { CarriedMeta } from '../../lib/revision-changes'
import { keptMeasurements, MeasurementsGroup } from './measurements-group'
import { measurementTotals } from './measurement-total'
import { FindingFilterBar, NoSuchFindings } from './finding-filter-bar'
import { CarriedFrom, EarlierBar, type CheckFixed } from './review-carry-groups'
import { scrollTravel } from '@/components/motion/reduced-motion'

export type OpenMark = (annotation: AnnotationView, byKeyboard?: boolean) => void

const rowClassName = 'group/row after:bg-border relative after:absolute after:right-3 after:bottom-0 after:left-[50px] after:h-px last:after:hidden'

const Row = memo(function Row({
  annotation,
  viewerId,
  canDecide,
  selected,
  unread,
  onHover,
  onOpen,
  onRemind,
  decided = null,
  carried = null,
}: {
  annotation: AnnotationView
  viewerId: string | null
  canDecide: boolean
  selected: boolean
  unread: boolean
  onHover: (annotationId: string | null) => void
  onOpen: OpenMark
  /** Someone else holds it: the reader may nudge them (the hover action, or E). */
  onRemind?: (annotation: AnnotationView) => Promise<unknown>
  decided?: MeetingRecordView | null
  carried?: CarriedMeta | null
}): JSX.Element {
  const [hovered, setHovered] = useState(false)
  return (
    <>
      <button data-attr="review-row"
        type="button"
        data-testid="review-row"
        aria-current={selected || undefined}
        onClick={(event) => onOpen(annotation, event.detail === 0)}
        onPointerEnter={() => {
          setHovered(true)
          onHover(annotation.id)
        }}
        onPointerLeave={() => {
          setHovered(false)
          onHover(null)
        }}
        className={ballRowClassName(selected)}
      >
        <BallRowContent annotation={annotation} viewerId={viewerId} canDecide={canDecide} unread={unread} decided={decided} carried={carried} />
      </button>
      {onRemind && <RemindAction annotation={annotation} armed={hovered || selected} onRemind={onRemind} />}
    </>
  )
})

function ListedRow({ ref, ...row }: ComponentProps<typeof Row> & { ref?: Ref<HTMLLIElement> }): JSX.Element {
  return (
    <li ref={ref} className={rowClassName}>
      <Row {...row} />
    </li>
  )
}

function RemindAction({
  annotation,
  armed,
  onRemind,
}: {
  annotation: AnnotationView
  armed: boolean
  onRemind: (annotation: AnnotationView) => Promise<unknown>
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const remind = useRef<() => void>(() => {})
  remind.current = () => {
    if (state === 'sending' || state === 'sent') return
    setState('sending')
    onRemind(annotation).then(
      () => setState('sent'),
      () => setState('failed'),
    )
  }
  useEffect(() => {
    if (!armed) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'e' || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return
      event.preventDefault()
      remind.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [armed])
  const holder = annotation.sentAt ? annotation.createdByName : annotation.assigneeName
  const status = (state === 'sent' || state === 'failed') && (
    <p role="status" className={cn('-mt-1.5 pr-3 pb-2 pl-[50px] text-xs leading-4', state === 'failed' ? 'text-destructive' : 'text-muted-foreground')} data-testid="review-row-reminded">
      {state === 'sent' ? t('review.row.reminded', { name: holder ?? t('review.someone') }) : t('review.row.remindFailed')}
    </p>
  )
  const receipt = <Arrival>{status || null}</Arrival>
  if (state === 'sent') return receipt
  return (
    <>
      {receipt}
      <button
        type="button"
        data-attr="review-row-remind"
        data-testid="review-row-remind"
        onClick={() => remind.current()}
        aria-keyshortcuts="E"
        className="bg-card touch-target absolute top-7 right-3 inline-flex h-5 items-center gap-1 rounded-sm px-2 text-xs font-medium opacity-0 shadow-[0_0_0_1px_var(--border)] transition-opacity duration-quick ease-out group-hover/row:opacity-100 focus-visible:opacity-100"
      >
        {t('review.row.remind')}
        <kbd className="text-muted-foreground font-sans">E</kbd>
      </button>
    </>
  )
}

function Pages({
  marks,
  review,
  onOpen,
  onRemind,
}: {
  marks: readonly AnnotationView[]
  review: DocumentReview
  onOpen: OpenMark
  onRemind?: (annotation: AnnotationView) => Promise<unknown>
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const pages = [...new Set(marks.map((annotation) => annotation.page))]
  const headed = new Set(review.annotations.map((annotation) => annotation.page)).size > 1
  return (
    <>
      {pages.map((page) => (
        <section key={page} aria-label={t('review.page', { page })}>
          {headed && (
            <h3 className="text-muted-foreground pt-3 pr-3 pb-1 pl-4 text-[11px] font-medium">
              {t('review.page', { page })}
            </h3>
          )}
          <ul>
            <PresentRows>
              {marks
                .filter((annotation) => annotation.page === page)
                .map((annotation) => (
                  <ListedRow
                    key={annotation.id}
                    annotation={annotation}
                    viewerId={review.me}
                    canDecide={review.canAnnotate}
                    selected={annotation.id === review.selectedId}
                    unread={review.unread.has(annotation.id) && annotation.id !== review.selectedId}
                    onHover={review.hover}
                    onOpen={onOpen}
                    onRemind={onRemind}
                    decided={review.meeting.lineOf(annotation)}
                    carried={carriedOf(review, annotation)}
                  />
                ))}
            </PresentRows>
          </ul>
        </section>
      ))}
    </>
  )
}

const SHOWN = 8

export function ReviewPanel({
  review,
  onOpen,
  onWalkProposals,
  onCheckFixed,
  meeting,
  presentation = 'rail',
}: {
  review: DocumentReview
  onOpen: OpenMark
  onWalkProposals?: () => void
  onCheckFixed?: CheckFixed
  meeting?: ReviewMeetingActions
  presentation?: 'rail' | 'sheet'
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { balls, focus, setFocus, load } = review
  const measurements = keptMeasurements(review.annotations)
  const toggle = (key: BallKey) => setFocus(focus === key ? null : key)
  const empty = balls.groups.length === 0
  const [by, setBy] = useState<BulkBy>('area')
  const scroller = useRef<HTMLDivElement>(null)
  useSwapFade(scroller, load)

  return (
    <aside
      data-testid="review-panel"
      aria-label={t('annotations.section')}
      className={cn(
        'bg-background flex flex-col',
        presentation === 'rail' ? 'h-full w-[22rem] shrink-0 border-l max-lg:hidden' : 'min-h-0 flex-1',
      )}
    >
      <ReviewPanelHead review={review} />
      <ChangesInPanel review={review} />
      <div className="px-4">
        <SinceLastVisit review={review} />
      </div>
      <div className="pt-2">
        <FindingFilterBar review={review} />
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {load === 'loading' ? (
          <div className="flex justify-center py-10">
            <Spinner size="sm" />
          </div>
        ) : load === 'error' ? (
          <div className="space-y-2 px-2 py-6 text-center">
            <p className="text-muted-foreground text-sm">{t('annotations.loadError')}</p>
            <Button type="button" variant="secondary" size="sm" onClick={review.retry}>
              {t('annotations.retry')}
            </Button>
          </div>
        ) : (
          <>
            <Arrival>
              {!review.tape.available && <EarlierBar review={review} onCheckFixed={onCheckFixed} />}
            </Arrival>
            {empty && (review.findingFilter === 'all' ? <EmptyList review={review} /> : <NoSuchFindings />)}
            {empty && review.findingFilter === 'all' && review.round.loaded && !review.round.review && review.canAnnotate && (
              <p className="text-muted-foreground px-2 pt-4 text-center text-xs" data-testid="review-none-start">
                {t('review.head.noneStart')}
              </p>
            )}
            {balls.groups.map((group) => (
              <BallSection
                key={group.key}
                group={group}
                review={review}
                open={focus === group.key}
                onToggle={() => toggle(group.key)}
                onOpen={onOpen}
                by={by}
                action={
                  group.key === 'note' ? (
                    <NoteAll review={review} changes={group.marks} by={by} onBy={setBy} />
                  ) : group.key === 'you' && onWalkProposals && group.marks.some((annotation) => annotation.status === 'proposed') ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      data-testid="review-walk-proposals"
                      onClick={onWalkProposals}
                    >
                      {t('review.walkProposals')}
                    </Button>
                  ) : null
                }
              />
            ))}
            {balls.closed && (
              <BallSection
                group={balls.closed}
                review={review}
                open={focus === 'closed'}
                onToggle={() => toggle('closed')}
                onOpen={onOpen}
              />
            )}
            {review.carried.map((group) => (
              <CarriedFrom key={group.from.id} review={review} group={group} onCheckFixed={onCheckFixed} />
            ))}
            {balls.also.length > 0 && <AlsoInReview people={balls.also} />}
            {measurements.length > 0 && (
              <MeasurementsGroup count={measurements.length} totals={measurementTotals(measurements)}>
                {measurements.map((annotation) => (
                  <ListedRow
                    key={annotation.id}
                    annotation={annotation}
                    viewerId={review.me}
                    canDecide={review.canAnnotate}
                    selected={annotation.id === review.selectedId}
                    unread={review.unread.has(annotation.id) && annotation.id !== review.selectedId}
                    onHover={review.hover}
                    onOpen={onOpen}
                  />
                ))}
              </MeasurementsGroup>
            )}
          </>
        )}
      </div>
      <ReviewResponseBlock review={review} />
      <ReviewPanelFoot review={review} meeting={meeting} />
    </aside>
  )
}

export function groupTitle(t: Translator, group: BallGroup): string {
  const count = ballCount(group)
  if (group.key === 'note') return t('review.balls.note', { count: group.marks.length })
  if (group.person) {
    const { name } = group.person
    if (group.toNote > 0) return t('review.balls.personToNote', { name, count, notes: group.toNote })
    const role = roleOf(group.person)
    if (!role) return t('review.balls.person', { name, count })
    return t('review.balls.personRole', { name, count, role: 'label' in role ? role.label : t(`review.balls.does.${role.does}`) })
  }
  return t(`review.balls.${group.key as 'you' | 'unassigned' | 'office' | 'closed'}`, { count })
}

/** A folded person's one line: overdue first, else the response they owe, else the one they gave. */
function FoldedMeta({ group, review }: { group: BallGroup; review: DocumentReview }): ReactNode {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const today = localCalendarDay()
  const day = (value: string) => formatShortDay(value, locale, today)
  if (group.key === 'you' || group.key === 'closed' || group.key === 'note') return null
  const late = group.marks.filter((annotation) => isOverdue(annotation, today) && !annotation.doneAt)
  const lateSince = late.map((annotation) => annotation.dueOn as string).sort()[0]
  if (lateSince) {
    return (
      <span className="text-warning inline-flex items-center gap-1 font-medium" data-testid="review-group-late">
        <Clock className="size-3" aria-hidden />
        {t('review.balls.overdueSince', { day: day(lateSince) })}
      </span>
    )
  }
  const current = review.round.review
  if (!group.person || !current) return null
  const number = current.revisionNumber ?? 0
  if (group.response) {
    return current.dueOn ? t('review.response.owedFolded', { number, day: day(current.dueOn) }) : t('review.response.owedFoldedNoDue', { number })
  }
  const member = current.people.find((person) => person.personId === group.person?.userId)
  if (member?.response && member.respondedAt) {
    return t('review.response.given', { response: t(`review.response.words.${member.response}`), day: day(localCalendarDay(new Date(member.respondedAt))) })
  }
  return null
}

/** The response a person owes, as the last row of their group; the reader's own points down to where it is given. */
function ResponseRow({ group, review }: { group: BallGroup; review: DocumentReview }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const current = review.round.review
  if (!group.response || !current) return null
  const number = current.revisionNumber ?? 0
  const due = current.dueOn ? formatShortDay(current.dueOn, locale) : null
  if (group.key === 'you') {
    return (
      <li className={rowClassName}>
        <button
          type="button"
          data-attr="review-response-row"
          data-testid="review-response-row"
          onClick={() => document.getElementById(RESPONSE_BLOCK_ID)?.scrollIntoView({ block: 'nearest', behavior: scrollTravel() })}
          className="text-muted-foreground hover:bg-hover flex h-10 w-full pointer-coarse:min-h-11 items-center gap-3.5 pr-3 pl-4 text-left text-xs shadow-[inset_0_1px_0_var(--border)] transition-colors duration-quick ease-out"
        >
          <CornerUpLeft className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            <b className="text-foreground font-medium">{t('review.response.yours', { number })}</b>
            {due && ` · ${t('review.row.due', { day: due })}`}
          </span>
          <ArrowDown className="size-3.5 shrink-0" aria-hidden />
        </button>
      </li>
    )
  }
  return (
    <li className={rowClassName} data-testid="review-response-row">
      <div className="flex h-14 items-center gap-3.5 pr-3 pl-4">
        <span className="text-muted-foreground grid size-5 shrink-0 place-items-center">
          <CornerUpLeft className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-foreground block truncate text-[13px] leading-5 font-medium">{t('review.response.owed', { number })}</span>
          <span className="text-muted-foreground block truncate text-xs leading-4">
            {due ? t('review.response.owedMeta', { day: due }) : t('review.response.owedMetaNoDue')}
          </span>
        </span>
      </div>
    </li>
  )
}

function BallSection({
  group,
  review,
  open,
  onToggle,
  onOpen,
  by = 'area',
  action = null,
}: {
  group: BallGroup
  review: DocumentReview
  open: boolean
  onToggle: () => void
  onOpen: OpenMark
  by?: BulkBy
  action?: ReactNode
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [all, setAll] = useState(false)
  const [alsoOpen, setAlsoOpen] = useState(false)
  const lens = group.key === 'you' ? lensOf(review, group.marks) : null
  const who = group.key === 'you' ? (review.room.self ? { userId: review.room.self.userId, name: review.room.self.name } : null) : group.person
  const note = group.key === 'note'
  const guarded = note ? group.marks.filter((annotation) => annotation.change?.guard && !hasNoted(annotation, review.me)) : []
  const listed = note ? group.marks.filter((annotation) => !guarded.includes(annotation)) : (lens?.inLens ?? group.marks)
  const shown = all ? listed : listed.slice(0, SHOWN)
  const listRef = useRef<HTMLDivElement>(null)
  useHeightGlide(listRef, all)
  const tm = useTranslations(reviewMeetingsCopy)
  const { locale } = useLocale()
  const minutes = group.key === 'closed' ? review.meeting.lastMinutes : null
  const title = minutes
    ? tm('closedSince', { day: formatShortDay(minutes.day, locale), count: closedSince(group.marks, minutes.day).length })
    : groupTitle(t, group)
  const remindable = group.key.startsWith('person:') && !isGuestId(group.person?.userId ?? '') && review.canAnnotate
  const onRemind = remindable ? (annotation: AnnotationView) => review.round.remind(annotation.id) : undefined
  return (
    <Collapsible asChild open={open}>
      <section
        aria-label={title}
        data-testid="review-group"
        data-group={group.key}
        className={open ? 'pt-4 pb-2' : 'pt-3 pb-1'}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-attr="review-group-toggle"
            data-testid="review-group-toggle"
            aria-expanded={open}
            onClick={onToggle}
            className="text-muted-foreground hover:text-foreground flex min-h-5 min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium transition-colors duration-quick ease-out focus-visible:underline pointer-coarse:min-h-11"
          >
            {who && (
              <span aria-hidden className="contents">
                <PersonAvatar person={who} size="xs" />
              </span>
            )}
            <span className="min-w-0 flex-1 truncate">
              <span className="inline-block max-w-full truncate align-bottom">{title}</span>
            </span>
            <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-quick ease-out motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
          </button>
          {open && action}
        </div>
        <Collapsible open={!open}>
          <CollapsibleContent className={cn('text-muted-foreground mt-0.5 truncate text-xs', who && 'pl-6.5')} data-testid="review-group-meta">
            <FoldedMeta group={group} review={review} />
          </CollapsibleContent>
        </Collapsible>
        <CollapsibleContent ref={listRef} className="bg-card mt-2 overflow-hidden rounded-surface border">
          {note && listed.length >= GROUP_CHANGES_FROM ? (
            <ChangeGroups review={review} changes={listed} by={by} renderItems={(items) => <Pages marks={items} review={review} onOpen={onOpen} />} />
          ) : (
            <Pages key={`${review.findingFilter}:${all}`} marks={shown} review={review} onOpen={onOpen} onRemind={onRemind} />
          )}
          {shown.length < listed.length && !(note && listed.length >= GROUP_CHANGES_FROM) && (
            <button
              type="button"
              data-attr="review-group-more"
              data-testid="review-group-more"
              onClick={() => setAll(true)}
              className="text-muted-foreground hover:text-foreground hover:bg-hover shadow-[inset_0_1px_0_var(--border)] flex h-12 w-full items-center pl-[50px] text-left text-[13px] transition-colors duration-quick ease-out"
            >
              {t('review.balls.more', { count: listed.length - shown.length })}
            </button>
          )}
          {guarded.length > 0 && (
            <>
              <p className="text-muted-foreground px-4 pt-2.5 text-xs shadow-[inset_0_1px_0_var(--border)]" data-testid="review-needs-a-look">
                <span className="text-warning inline-flex items-center gap-1 font-medium">
                  <TriangleAlert className="size-3" aria-hidden />
                  {t('review.balls.needsALook', { count: guarded.length })}
                </span>
                {t('review.balls.notInBulk')}
              </p>
              <Pages marks={guarded} review={review} onOpen={onOpen} />
            </>
          )}
          {group.response && (
            <ul>
              <ResponseRow group={group} review={review} />
            </ul>
          )}
          {lens && (
            <Collapsible open={alsoOpen}>
              <AlsoWaitingRow count={lens.also.length} open={alsoOpen} onToggle={() => setAlsoOpen(!alsoOpen)} />
              <CollapsibleContent>
                <Pages marks={lens.also} review={review} onOpen={onOpen} onRemind={onRemind} />
              </CollapsibleContent>
            </Collapsible>
          )}
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

const ALSO_ROOM = 44

function AlsoInReview({ people }: { people: readonly BallPerson[] }): JSX.Element {
  const t = useTranslations(filesCopy)
  const names = people.map((person) => person.name).join(', ')
  const whole = t('review.balls.also', { names })
  return (
    <section data-testid="review-also" className="text-muted-foreground flex min-h-7 items-center gap-2 pt-3 pb-1 text-sm">
      {whole.length <= ALSO_ROOM ? (
        <span className="min-w-0 flex-1">{whole}</span>
      ) : (
        <>
          <span className="shrink-0">{t('review.balls.alsoCount', { count: people.length })}</span>
          <span className="flex gap-0.5" title={names}>
            {people.map((person) => (
              <PersonAvatar key={person.userId} person={person} size="xs" />
            ))}
          </span>
        </>
      )}
    </section>
  )
}

function EmptyList({ review }: { review: DocumentReview }): JSX.Element {
  const t = useTranslations(filesCopy)
  const touch = useMediaQuery('(pointer: coarse)')
  const allDone = review.annotations.some((annotation) => !isMeasurement(annotation) && !isLive(annotation))
  const Icon = allDone ? CheckCheck : MousePointerClick
  const key = allDone ? 'done' : review.canAnnotate ? 'none' : 'readOnly'
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center" data-testid="review-empty">
      <span className="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-full">
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="text-foreground mt-3 text-sm font-medium">{t(`review.empty.${key}Title`)}</p>
      <p className="text-muted-foreground mt-1 text-xs leading-5">
        {key === 'none' && touch ? t('review.empty.noneBodyTouch') : t(`review.empty.${key}Body`)}
      </p>
    </div>
  )
}
