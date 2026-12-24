'use client'

import { useRef, useState, type JSX } from 'react'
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
import { IssueDialog } from './issue-dialog'
import { IssueRow } from './issue-row'
import { matchesOpenPoint, OPEN_POINTS_QUERY_PARAM } from './open-point-query'

type AssigneeChoice = 'all' | 'me'
type DueChoice = 'all' | ProjectMarkDue

export const OPEN_POINTS_DEFAULT_FILTERS: ProjectMarksFilters = {}

const filtersOf = (assignee: AssigneeChoice, due: DueChoice): ProjectMarksFilters => ({
  ...(assignee === 'me' ? { assignee: ME } : {}),
  ...(due === 'all' ? {} : { due }),
})

function choicesOf(params: Pick<URLSearchParams, 'get'> | null): { assignee: AssigneeChoice; due: DueChoice } {
  const due = params?.get('due')
  return {
    assignee: params?.get('assignee') === ME ? 'me' : 'all',
    due: due && (PROJECT_MARK_DUE as readonly string[]).includes(due) ? (due as ProjectMarkDue) : 'all',
  }
}

function choicesFromChips(
  next: readonly string[],
  previous: { assignee: AssigneeChoice; due: DueChoice }
): { assignee: AssigneeChoice; due: DueChoice } {
  const filtered = previous.assignee !== 'all' || previous.due !== 'all'
  if (filtered && next.includes(ALL_CHIP)) return { assignee: 'all', due: 'all' }
  const dues = next.filter((value): value is ProjectMarkDue => (PROJECT_MARK_DUE as readonly string[]).includes(value))
  return { assignee: next.includes('me') ? 'me' : 'all', due: dues.find((value) => value !== previous.due) ?? dues[0] ?? 'all' }
}

const ALL_CHIP = 'all'

function hrefOf(pathname: string, current: string, assignee: AssigneeChoice, due: DueChoice, search: string): string {
  const params = new URLSearchParams(current)
  if (assignee === 'me') params.set('assignee', ME)
  else params.delete('assignee')
  if (due !== 'all') params.set('due', due)
  else params.delete('due')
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
}

export function OpenPointsPanel({ projectId, currentUserId, initial, filing = null }: OpenPointsPanelProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const pathname = usePathname() ?? `/app/projects/${projectId}/files/open-points`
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
  const filters = filtersOf(assignee, due)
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
    window.history.replaceState(null, '', rest ? `${pathname}?${rest}` : pathname)
  }
  const listRef = useRef<HTMLDivElement>(null)
  useSwapFade(listRef, list.load)
  const phone = useMediaQuery(PHONE_QUERY)
  const protocol = (
    <ProjectProtocolMenu
      projectId={projectId}
      filters={filters}
      filing={filing}
      restricted={list.load === 'ready' ? list.restricted : null}
      compact={phone}
    />
  )
  const loadMore = (
    <LoadMore
      hasMore={list.hasMore}
      loading={list.more === 'loading'}
      failed={list.more === 'error'}
      onLoadMore={list.loadMore}
      loadMoreLabel={t('openPoints.loadMore')}
      loadingLabel={t('openPoints.loadingMore')}
      failedLabel={t('openPoints.loadMoreFailed')}
    />
  )

  return (
    <div className="h-full overflow-y-auto">
      {/* The listing's container and edges (1280px, 32px; 16px on a phone), as „Alle Dateien“: centred at 896px the
          tab had a left edge of its own. */}
      <div className="flex listing-container flex-col gap-6 px-4 pb-4 pt-2 md:gap-8 md:px-8" data-testid="open-points" /* 32px between sections (paper on a desk, principle 5); 24 on a phone */>
        {/* The title and the way back are the section frame's (`Dateien ›`); the protocol is this page's action. */}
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

        {/* The Jour fixe's two questions as one row of filter chips, „Alle“ picked while none of the others is. Two
            tracks each showing „Alle“, under the tabs' track, were three choices stacked where one row answers both;
            „Überfällig“ and „Bald“ exclude each other, „Für Sie“ goes with either. A chip is a 28px pill of the desk's
            fill, picked the selected grey and its tick: never the press's shape, never a thumb (a thumb lives on a track). */}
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
            <Check className="hidden size-3.5 in-data-[state=on]:block" aria-hidden />
            {t('openPoints.filters.all')}
          </ToggleGroupItem>
          <ToggleGroupItem value="me" data-testid="open-points-assignee-me">
            <Check className="hidden size-3.5 in-data-[state=on]:block" aria-hidden />
            {t('openPoints.filters.me')}
          </ToggleGroupItem>
          <ToggleGroupItem value="overdue" data-testid="open-points-due-overdue">
            <Check className="hidden size-3.5 in-data-[state=on]:block" aria-hidden />
            {t('openPoints.filters.overdue')}
          </ToggleGroupItem>
          <ToggleGroupItem value="soon" title={t('openPoints.filters.soonHint')} data-testid="open-points-due-soon">
            <Check className="hidden size-3.5 in-data-[state=on]:block" aria-hidden />
            {t('openPoints.filters.soon')}
          </ToggleGroupItem>
        </ToggleGroup>

        <div ref={listRef} className="flex flex-col gap-6 md:gap-8">
          {list.load === 'loading' ? (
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
          ) : list.marks.length + list.issues.length === 0 ? (
            <EmptyState variant="bare"
              icon={CheckCheck}
              title={t(filtered ? 'openPoints.empty.filteredTitle' : 'openPoints.empty.noneTitle')}
              description={t(filtered ? 'openPoints.empty.filteredBody' : 'openPoints.empty.noneBody')}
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
              {issues.length > 0 && (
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
              )}
              {byDocument(shown).map((group) => (
                <section key={group.documentId} aria-label={group.documentName} className="flex flex-col" data-testid="open-points-document">
                  {/* The glyph on the column's edge in the points' 24px marker column, so the name stands on their text's
                      edge. A line as tall as its tonal press (32px, 44px under touch): an overhanging fill reached the first
                      point on a phone. */}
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
