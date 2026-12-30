'use client'

import { useRef, useState, type JSX, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { WhileOpen } from '@/components/ui/while-open'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { cn } from '@/lib/utils'
import { AlertTriangle, Check, CheckCheck, ChevronRight, FileText, MessageSquareText, RefreshCw, SearchX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadMore } from '@/components/ui/load-more'
import { PresentChips } from '@/components/motion/presence-list'
import { ProjectSectionActions } from '@/components/shell/project-section-frame'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { PHONE_QUERY } from '@/hooks/use-is-mobile'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { ME } from '@/lib/auth/me'
import {
  PROJECT_MARK_DUE,
  type ProjectMarkDue,
  type ProjectMarksFilters,
  type ProjectProtocolFilters,
  type ProjectMarksResponse,
  type ProjectMarkView,
} from '@/lib/annotations/project-types'
import { useProjectMarks } from '../../hooks/use-project-marks'
import { reviewFilesHref } from '../../lib/open-review'
import { MarkRowContent, markRowClassName } from '../review/mark-row'
import { ProjectProtocolMenu } from './project-protocol-menu'
import { FileSearchField, TOOL_ROW_SEARCH_CLASS } from '../file-search-bar'
import { ISSUE_PARAM } from '@/lib/project-issues/wire'
import { matchesEveryWord } from '@/shared/utils/every-word'
import { afterLayerSteps } from '@/shared/navigation/layer-steps'
import { IssueDialog } from './issue-dialog'
import { IssueRow } from './issue-row'
import { matchesOpenPoint, OPEN_POINTS_QUERY_PARAM } from './open-point-query'

type AssigneeChoice = 'all' | 'me'
type DueChoice = 'all' | ProjectMarkDue | typeof CLOSED

const CLOSED = 'closed'

export const OPEN_POINTS_DEFAULT_FILTERS: ProjectMarksFilters = {}

const isDue = (value: string | null | undefined): value is ProjectMarkDue => (PROJECT_MARK_DUE as readonly string[]).includes(value ?? '')

const openFiltersOf = (assignee: AssigneeChoice, due: DueChoice): ProjectProtocolFilters => ({
  ...(assignee === 'me' ? { assignee: ME } : {}),
  ...(isDue(due) ? { due } : {}),
})

function choicesOf(params: Pick<URLSearchParams, 'get'> | null): { assignee: AssigneeChoice; due: DueChoice } {
  const due = params?.get('due')
  return {
    assignee: params?.get('assignee') === ME ? 'me' : 'all',
    due: params?.get('status') === CLOSED ? CLOSED : isDue(due) ? due : 'all',
  }
}

function choicesFromChips(
  next: readonly string[],
  previous: { assignee: AssigneeChoice; due: DueChoice }
): { assignee: AssigneeChoice; due: DueChoice } {
  const filtered = previous.assignee !== 'all' || previous.due !== 'all'
  if (filtered && next.includes(ALL_CHIP)) return { assignee: 'all', due: 'all' }
  const dues = next.filter((value): value is ProjectMarkDue | typeof CLOSED => value === CLOSED || isDue(value))
  return { assignee: next.includes('me') ? 'me' : 'all', due: dues.find((value) => value !== previous.due) ?? dues[0] ?? 'all' }
}

const ALL_CHIP = 'all'

function hrefOf(pathname: string, current: string, assignee: AssigneeChoice, due: DueChoice, search: string): string {
  const params = new URLSearchParams(current)
  if (assignee === 'me') params.set('assignee', ME)
  else params.delete('assignee')
  if (isDue(due)) params.set('due', due)
  else params.delete('due')
  if (due === CLOSED) params.set('status', CLOSED)
  else params.delete('status')
  if (search.trim() !== '') params.set(OPEN_POINTS_QUERY_PARAM, search)
  else params.delete(OPEN_POINTS_QUERY_PARAM)
  const query = params.toString()
  return query ? `${pathname}?${query}` : pathname
}

function byDocument(marks: readonly ProjectMarkView[]): { documentId: string; documentName: string; marks: ProjectMarkView[] }[] {
  const groups = new Map<string, { documentId: string; documentName: string; marks: ProjectMarkView[] }>()
  for (const mark of marks) {
    const group = groups.get(mark.documentId) ?? { documentId: mark.documentId, documentName: mark.documentName, marks: [] }
    group.marks.push(mark)
    groups.set(mark.documentId, group)
  }
  return [...groups.values()]
}

export interface OpenPointsPanelProps {
  projectId: string
  currentUserId: string | null
  initial: ProjectMarksResponse | null
  filing?: { projectName: string } | null
  /** Where else something is still undecided. */
  alsoOpen?: ReactNode
}

const ChosenTick = ({ on }: { on: boolean }) => (
  <PresentChips>{on ? <Check key="tick" className="size-3.5" aria-hidden /> : null}</PresentChips>
)

export function OpenPointsPanel({ projectId, currentUserId, initial, filing = null, alsoOpen }: OpenPointsPanelProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const pathname = usePathname() ?? `/app/projects/${projectId}/open-points`
  const searchParams = useSearchParams()
  const [assignee, setAssigneeState] = useState<AssigneeChoice>(() => choicesOf(searchParams).assignee)
  const [due, setDueState] = useState<DueChoice>(() => choicesOf(searchParams).due)
  const [query, setQueryState] = useState(() => searchParams?.get(OPEN_POINTS_QUERY_PARAM) ?? '')
  const current = searchParams?.toString() ?? ''
  const here = hrefOf(pathname, current, assignee, due, query)
  const choose = (next: { assignee: AssigneeChoice; due: DueChoice }) => {
    setAssigneeState(next.assignee)
    setDueState(next.due)
    window.history.replaceState(null, '', hrefOf(pathname, current, next.assignee, next.due, query))
  }
  const search = (next: string) => {
    setQueryState(next)
    window.history.replaceState(null, '', hrefOf(pathname, current, assignee, due, next))
  }
  const closed = due === CLOSED
  const openFilters = openFiltersOf(assignee, due)
  const filters: ProjectMarksFilters = closed ? { ...openFilters, status: CLOSED } : openFilters
  const list = useProjectMarks(projectId, filters, { page: initial, filters: OPEN_POINTS_DEFAULT_FILTERS })
  const filtered = assignee !== 'all' || due !== 'all'
  const searching = query.trim() !== ''
  const shown = searching ? list.marks.filter((mark) => matchesOpenPoint(mark, query)) : list.marks
  const issues = searching ? list.issues.filter((issue) => matchesEveryWord([issue.body, issue.assigneeName], query)) : list.issues
  const [openIssue, setOpenIssue] = useState<string | null>(() => searchParams?.get(ISSUE_PARAM) ?? null)
  const linkedIssue = searchParams?.get(ISSUE_PARAM) ?? null
  const [seenLink, setSeenLink] = useState(linkedIssue)
  if (linkedIssue !== seenLink) {
    setSeenLink(linkedIssue)
    setOpenIssue(linkedIssue)
  }
  const showIssue = (issueId: string | null) => {
    setOpenIssue(issueId)
    const params = new URLSearchParams(current)
    if (issueId) params.set(ISSUE_PARAM, issueId)
    else params.delete(ISSUE_PARAM)
    const rest = params.toString()
    const write = (): void => window.history.replaceState(null, '', rest ? `${pathname}?${rest}` : pathname)
    if (issueId) write()
    else afterLayerSteps(write)
  }
  const listRef = useRef<HTMLDivElement>(null)
  const loading = list.load === 'loading'
  const [read, setRead] = useState({ load: list.load, afterFailure: false, answers: 0 })
  if (read.load !== list.load) {
    setRead({ load: list.load, afterFailure: read.load === 'error', answers: read.answers + (loading ? 0 : 1) })
  }
  useSwapFade(listRef, read.answers)
  const waiting = loading && (read.afterFailure || list.marks.length + list.issues.length === 0)
  const phone = useMediaQuery(PHONE_QUERY)
  const protocol = closed ? null : (
    <ProjectProtocolMenu
      projectId={projectId}
      filters={openFilters}
      filing={filing}
      restricted={list.load === 'ready' ? list.restricted : null}
      compact={phone}
    />
  )
  const loadMore = (
    <LoadMore
      hasMore={list.hasMore && !loading}
      loading={list.more === 'loading'}
      failed={list.more === 'error'}
      onLoadMore={list.loadMore}
      loadMoreLabel={t('openPoints.loadMore')}
      loadingLabel={t('openPoints.loadingMore')}
      failedLabel={t('openPoints.loadMoreFailed')}
    />
  )

  const emptyKind = closed ? 'closed' : filtered ? 'filtered' : 'none'
  const onlyDecisions = Boolean(alsoOpen) && !filtered && list.load === 'ready' && list.marks.length + list.issues.length === 0
  return (
    <div className="h-full overflow-y-auto">
      <div className="flex listing-container flex-col gap-6 px-4 pb-4 pt-2 md:gap-8 md:px-8" data-testid="open-points" /* 32px between sections (paper on a desk, principle 5); 24 on a phone */>
        {/* The title and the way back are the section frame's; the protocol is this page's action. */}
        <ProjectSectionActions onTitleLine={phone}>
          {phone ? (
            protocol
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-3" data-testid="open-points-tools">
              <FileSearchField
                className={TOOL_ROW_SEARCH_CLASS}
                size="sm"
                value={query}
                onChange={search}
                onSubmit={() => {}}
                onClear={() => search('')}
                placeholder={t('openPoints.search.placeholder')}
                searchLabel={t('openPoints.search.label')}
                resetLabel={t('openPoints.search.clear')}
              />
              <div className="ml-auto flex shrink-0 items-center">{protocol}</div>
            </div>
          )}
        </ProjectSectionActions>
        <p role="status" className="sr-only" data-testid="open-points-search-status">
          {searching && list.load === 'ready' ? t('openPoints.search.results', { count: shown.length + issues.length }) : ''}
        </p>

        {/* „Überfällig“, „Bald“ and „Erledigt“ exclude each other, „Für Sie“ goes with each. A chip is never a thumb: that lives on a track. */}
        <ToggleGroup
          type="multiple"
          value={filtered ? [...(assignee === 'me' ? ['me'] : []), ...(due === 'all' ? [] : [due])] : [ALL_CHIP]}
          onValueChange={(next) => choose(choicesFromChips(next, { assignee, due }))}
          variant="chip"
          size="sm"
          className="gap-2 [&>button]:text-name"
          aria-label={t('openPoints.filters.label')}
          data-testid="open-points-filters"
        >
          <ToggleGroupItem value={ALL_CHIP} data-testid="open-points-all">
            <ChosenTick on={!filtered} />
            {t('openPoints.filters.all')}
          </ToggleGroupItem>
          <ToggleGroupItem value="me" data-testid="open-points-assignee-me">
            <ChosenTick on={assignee === 'me'} />
            {t('openPoints.filters.me')}
          </ToggleGroupItem>
          <ToggleGroupItem value="overdue" data-testid="open-points-due-overdue">
            <ChosenTick on={due === 'overdue'} />
            {t('openPoints.filters.overdue')}
          </ToggleGroupItem>
          <ToggleGroupItem value="soon" title={t('openPoints.filters.soonHint')} data-testid="open-points-due-soon">
            <ChosenTick on={due === 'soon'} />
            {t('openPoints.filters.soon')}
          </ToggleGroupItem>
          <ToggleGroupItem value={CLOSED} data-testid="open-points-closed">
            <ChosenTick on={closed} />
            {t('openPoints.filters.closed')}
          </ToggleGroupItem>
        </ToggleGroup>

        {!onlyDecisions && alsoOpen}
        <div
          ref={listRef}
          aria-busy={loading || undefined}
          className="flex flex-col gap-6 transition-opacity duration-deliberate ease-move aria-busy:opacity-60 md:gap-8"
        >
          {waiting ? (
            <div className="flex justify-center py-12" role="status" aria-label={t('openPoints.loading')}>
              <Spinner size="sm" />
            </div>
          ) : list.load === 'error' ? (
            <EmptyState
              variant="bare"
              icon={AlertTriangle}
              tone="destructive"
              title={t('openPoints.loadError')}
              action={
                <Button variant="secondary" size="sm" onClick={list.retry} data-testid="open-points-retry">
                  <RefreshCw className="size-3.5" aria-hidden />
                  {t('openPoints.retry')}
                </Button>
              }
            />
          ) : onlyDecisions ? (
            <div className="flex flex-col items-center gap-1 py-24 text-center [&>a]:self-center" data-testid="open-points-only-decisions">
              {alsoOpen}
            </div>
          ) : list.marks.length + list.issues.length === 0 ? (
            <EmptyState variant="bare"
              icon={CheckCheck}
              title={t(`openPoints.empty.${emptyKind}Title`)}
              description={t(`openPoints.empty.${emptyKind}Body`)}
              data-testid="open-points-empty"
            />
          ) : shown.length + issues.length === 0 ? (
            <>
              <EmptyState
                variant="bare"
                icon={SearchX}
                title={t('openPoints.search.noneTitle', { query })}
                description={t('openPoints.search.noneHint')}
                data-testid="open-points-no-match"
                action={
                  <Button variant="secondary" size="sm" onClick={() => search('')}>
                    {t('openPoints.search.clear')}
                  </Button>
                }
              />
              {loadMore}
            </>
          ) : (
            <>
              {issues.length > 0 ? (
                <section aria-label={t('openPoints.fromChats')} className="flex flex-col" data-testid="open-points-from-chats">
                  <div className="flex min-h-8 items-center gap-3 pointer-coarse:min-h-11">
                    <span className="flex w-6 shrink-0 justify-start">
                      <MessageSquareText className="text-muted-foreground size-4" aria-hidden />
                    </span>
                    <h2 className="min-w-0 flex-1 text-section">{t('openPoints.fromChats')}</h2>
                  </div>
                  <ul className="-mx-2.5 flex flex-col">
                    {issues.map((issue) => (
                      <li key={issue.id} className={ROW_HAIRLINE_MARKS}>
                        <IssueRow issue={issue} viewerId={currentUserId} onOpen={() => showIssue(issue.id)} />
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {byDocument(shown).map((group) => (
                <section key={group.documentId} aria-label={group.documentName} className="flex flex-col" data-testid="open-points-document">
                  {/* As tall as its tonal press (32px, 44px under touch), so the press never reaches the first point. */}
                  <div className="flex min-h-8 items-center gap-3 pointer-coarse:min-h-11">
                    <span className="flex w-6 shrink-0 justify-start">
                      <FileText className="text-muted-foreground size-4" aria-hidden />
                    </span>
                    {/* The heading is the one action of the group: it opens the document. No second press beside it. */}
                    <h2 className="min-w-0 flex-1 text-section">
                      <Link
                        href={reviewFilesHref(projectId, { documentId: group.documentId }, { back: here })}
                        aria-label={t('openPoints.openDocumentOf', { name: group.documentName })}
                        className="group/head inline-flex max-w-full items-center gap-1 rounded-control hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <span className="truncate">{group.documentName}</span>
                        <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                      </Link>
                    </h2>
                  </div>
                  <ul className="-mx-2.5 flex flex-col">
                    {group.marks.map((mark) => (
                      <li key={mark.id} className={ROW_HAIRLINE_MARKS}>
                        <Link
                          href={reviewFilesHref(
                            projectId,
                            { documentId: mark.documentId, annotationId: mark.id },
                            { back: here }
                          )}
                          className={cn(markRowClassName(), 'hover:bg-hover')}
                          data-testid="open-point-row"
                        >
                          <MarkRowContent annotation={mark} viewerId={currentUserId} showPage marker="verdict" columns />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {loadMore}
            </>
          )}
        </div>
      </div>
      <WhileOpen value={openIssue}>
        {(issueId, open) => <IssueDialog key={issueId} open={open} projectId={projectId} issueId={issueId} onChanged={list.refresh} onClose={() => showIssue(null)} />}
      </WhileOpen>
    </div>
  )
}

const ROW_HAIRLINE_MARKS = `${ROW_HAIRLINE} [--row-text:46px] [--row-end:10px]`
