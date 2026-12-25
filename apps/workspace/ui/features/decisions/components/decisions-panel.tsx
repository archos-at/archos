'use client'

import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { AlertTriangle, ChevronRight, RefreshCw, Search } from 'lucide-react'
import { PhoneBarSearch } from '@/components/shell/phone-bar-actions'
import { ProjectSectionActions } from '@/components/shell/project-section-frame'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { Spinner } from '@/components/ui/spinner'
import { WhileOpen } from '@/components/ui/while-open'
import { usePhoneLayout } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { DECISIONS_WAITING_PARAM, DECISION_PARAM, decisionsHref, type DecisionList, type DecisionView } from '@/lib/project-decisions/wire'
import { useDecisions } from '../hooks/use-decisions'
import { countRead, logTopics, namesOutside, waitingForReader } from '../lib/log'
import { AnswerDialog } from './answer-dialog'
import { CorrectDialog } from './correct-dialog'
import type { DecisionAction } from './decision-sentence'
import { DecisionTopic } from './decision-topic'
import { DecisionsSearch } from './decisions-search'
import { HistoryDialog } from './history-dialog'
import { RecordDialog, type Recording } from './record-dialog'
import { WithdrawDialog } from './withdraw-dialog'

type Showing =
  | { window: 'record'; recording: Recording }
  | { window: 'answer'; ids: readonly string[] }
  | { window: 'correct' | 'history' | 'withdraw'; decision: DecisionView }

const windowOf = (action: DecisionAction, decision: DecisionView): Showing => {
  if (action === 'answer') return { window: 'answer', ids: [decision.id] }
  if (action === 'decide') return { window: 'record', recording: { kind: 'answer', question: decision } }
  if (action === 'change') return { window: 'record', recording: { kind: 'change', earlier: decision } }
  return { window: action, decision }
}

export function DecisionsPanel({ projectId, initial }: { projectId: string; initial: DecisionList | null }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const phone = usePhoneLayout()
  const log = useDecisions(projectId, initial)
  const [query, setQuery] = useState('')
  const [seeking, setSeeking] = useState(false)
  const seek = useCallback(() => setSeeking(true), [])
  const leaveSearch = useCallback(() => {
    setSeeking(false)
    setQuery('')
  }, [])
  const [opened, show] = useOpenedDecision(projectId)
  const [showing, setShowing] = useState<Showing | null>(null)
  const waiting = waitingForReader(log.decisions)
  useWaitingLink(log.rest === 'complete', () => waiting.length > 0 && setShowing({ window: 'answer', ids: waiting.map(({ id }) => id) }))

  const topics = logTopics(log, { query, openedId: opened })
  const nothing = log.decisions.length + log.hints.length === 0
  const searching = query.trim() !== ''
  const unsorted = topics.length === 1 && topics[0]?.topic === null
  const close = (): void => setShowing(null)
  const written = (decision: DecisionView): void => {
    log.put(decision)
    leaveSearch()
    show(decision.id)
    void log.refresh()
  }
  const record = (): void => setShowing({ window: 'record', recording: { kind: 'new' } })
  const searchable = !nothing && log.load === 'ready'
  const search = seeking ? <DecisionsSearch value={query} onChange={setQuery} onClose={leaveSearch} /> : null

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="decisions">
      {!phone && (
        <ProjectSectionActions onTitleLine>
          <div className="flex items-center gap-2">
            {search && <div className="flex w-56">{search}</div>}
            {searchable && !seeking && (
              <Button variant="ghost" size="icon" aria-label={t('search.label')} onClick={seek} data-attr="decisions-search-open" data-testid="decisions-search-open">
                <Search aria-hidden />
              </Button>
            )}
            {log.mayRecord && (
              <Button size="sm" onClick={record} data-attr="decision-new" data-testid="decision-new">
                {t('record.start')}
              </Button>
            )}
          </div>
        </ProjectSectionActions>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex max-w-5xl flex-col gap-8 px-4 pt-4 pb-10 md:gap-10 md:px-8 md:pt-8">
          <p role="status" className="sr-only">
            {searching && log.load === 'ready' ? t('search.results', { count: countRead(topics) }) : ''}
          </p>
          {phone && search}
          {phone && searchable && <PhoneBarSearch label={t('search.label')} onOpen={seek} />}
          {log.load === 'loading' && (
            <div className="flex justify-center py-12" role="status" aria-label={t('loading')}>
              <Spinner size="sm" />
            </div>
          )}
          {log.load === 'error' && (
            <EmptyState
              variant="bare"
              icon={AlertTriangle}
              tone="destructive"
              title={t('loadError')}
              action={
                <Button variant="secondary" size="sm" onClick={() => void log.refresh()} data-testid="decisions-retry">
                  <RefreshCw className="size-3.5" aria-hidden />
                  {t('retry')}
                </Button>
              }
            />
          )}
          {log.load === 'ready' && (
            <>
              {log.rest === 'error' && <LoadError title={t('partial')} onRetry={log.refresh} />}
              {waiting.length > 0 && !searching && (
                <button
                  type="button"
                  className="focus-visible:ring-ring/60 flex min-h-8 items-center gap-1 self-start rounded-control text-[15px] font-medium focus-visible:ring-2 pointer-coarse:min-h-11 md:ml-40"
                  onClick={() => setShowing({ window: 'answer', ids: waiting.map(({ id }) => id) })}
                  data-attr="decisions-waiting"
                  data-testid="decisions-waiting"
                >
                  {t('waiting', { count: waiting.length })}
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              )}
              {topics.length === 0 && (
                <div className="flex flex-col items-center py-24 text-center" data-testid={searching ? 'decisions-no-match' : 'decisions-empty'}>
                  <p className="text-[17px] leading-6 font-medium">{searching ? t('search.none', { query }) : t('empty.title')}</p>
                  {!searching && log.mayRecord && <p className="text-muted-foreground text-sm">{t('empty.body')}</p>}
                </div>
              )}
              {topics.map((topic) => (
                <DecisionTopic
                  key={topic.topic ?? ''}
                  topic={topic}
                  untitled={unsorted}
                  opened={opened}
                  mayRecord={log.mayRecord}
                  onOpen={show}
                  onAction={(action, decision) => setShowing(windowOf(action, decision))}
                />
              ))}
              {log.rest === 'loading' && (
                <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
                  <Spinner size="sm" />
                  {t('loadingRest')}
                </p>
              )}
            </>
          )}
        </div>
      </div>
      {phone && log.mayRecord && (
        <div className="shrink-0 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={record}
            className="bg-sheet text-muted-foreground focus-visible:ring-ring/60 h-12 w-full rounded-bubble px-4 text-left text-base shadow-sm focus-visible:ring-2"
            data-attr="decision-new"
            data-testid="decision-new"
          >
            {t('record.placeholder')}
          </button>
        </div>
      )}
      <WhileOpen value={showing}>
        {(now, open) => {
          const window = { open, projectId, readAgain: log.refresh, onClose: close }
          if (now.window === 'record') return <RecordDialog {...window} recording={now.recording} decisions={log.decisions} topics={log.topics} onRecorded={written} />
          if (now.window === 'answer') return <AnswerDialog {...window} ids={now.ids} decisions={log.decisions} names={namesOutside(log.decisions)} />
          if (now.window === 'correct') return <CorrectDialog {...window} decision={now.decision} decisions={log.decisions} topics={log.topics} onCorrected={written} />
          if (now.window === 'withdraw') return <WithdrawDialog {...window} decision={now.decision} />
          return <HistoryDialog open={open} projectId={projectId} decision={now.decision} onClose={close} />
        }}
      </WhileOpen>
    </div>
  )
}

/** The decision the address names. Opening another one changes the address and adds no step to go back through. */
function useOpenedDecision(projectId: string): [string | null, (decisionId: string | null) => void] {
  const pathname = usePathname() ?? decisionsHref(projectId)
  const params = useSearchParams()
  const linked = params?.get(DECISION_PARAM) ?? null
  const [opened, setOpened] = useState(linked)
  const [seen, setSeen] = useState(linked)
  if (linked !== seen) {
    setSeen(linked)
    setOpened(linked)
  }
  const show = useCallback(
    (decisionId: string | null): void => {
      setOpened(decisionId)
      window.history.replaceState(null, '', decisionId ? `${pathname}?${DECISION_PARAM}=${encodeURIComponent(decisionId)}` : pathname)
    },
    [pathname]
  )
  return [opened, show]
}

/** Whoever comes from the notice came to answer, so the first question is there. */
function useWaitingLink(ready: boolean, answer: () => void): void {
  const wanted = useSearchParams()?.get(DECISIONS_WAITING_PARAM) === 'me'
  const done = useRef(false)
  const latest = useRef(answer)
  useEffect(() => {
    latest.current = answer
  })
  useEffect(() => {
    if (!wanted || !ready || done.current) return
    done.current = true
    latest.current()
  }, [wanted, ready])
}
