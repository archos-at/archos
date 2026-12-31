'use client'

import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, ChevronRight, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { ProjectSectionActions } from '@/components/shell/project-section-frame'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { Spinner } from '@/components/ui/spinner'
import { WhileOpen } from '@/components/ui/while-open'
import { UploadFab, usePhoneLayout } from '@/features/documents'
import { useAddressQuery } from '@/hooks/use-address-query'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { answerDecisions, remindOfDecision, sayStillHolds, sayUnsure, takeBackConfirmation } from '@/lib/project-decisions/client'
import { DECISIONS_UNDECIDED_PARAM, DECISIONS_WAITING_PARAM } from '@/lib/project-decisions/href'
import type { DecisionSourceView, DecisionView } from '@/lib/project-decisions/view'
import type { DecisionFolder, DecisionList } from '@/lib/project-decisions/wire'
import { useDecisions } from '../hooks/use-decisions'
import { usePageTurns } from '../hooks/use-page-turns'
import { leadsTo, usePlace } from '../hooks/use-place'
import { filterChoices, isFiltering, matchesFilters, NO_FILTERS, partSearched, type DecisionFilters } from '../lib/filters'
import { emptyFolder, holdsOnlyPast, sizeOf } from '../lib/folders'
import { refusalOf } from '../lib/refusals'
import { countRead, holdingAgain, isPast, readLog, sameMatter, sentBackToReader, stillReplacing, namesOutside, waitingForReader } from '../lib/log'
import { useDecisionWords } from '../lib/use-decision-words'
import { AnswerDialog, type AnswerStart } from './answer-dialog'
import { AskAgainDialog } from './ask-again-dialog'
import { AttachToDecision } from './attach-to-decision'
import { CorrectDialog } from './correct-dialog'
import { DecisionPage } from './decision-page'
import { WhatChangedDialog } from './what-changed-dialog'
import { mayDecideAnew, mayPutRight, type DecisionAction } from '../lib/actions'
import { EndDialog } from './end-dialog'
import { SayOverDialog } from './say-over-dialog'
import { FolderSection } from './folder-section'
import { ActiveFilters, DecisionsSearch } from './decisions-search'
import { DecisionFolders, useFolderCount } from './decision-folders'
import { HistoryDialog } from './history-dialog'
import { OpenPlace } from './open-place'
import { RecordDialog, type Recording } from './record-dialog'
import { RenameFolderDialog } from './rename-folder-dialog'
import { TakeOffDialog } from './take-off-dialog'
import { WithdrawDialog } from './withdraw-dialog'

const LINE = 'focus-visible:ring-ring/60 flex min-h-8 items-center gap-1 self-start rounded-control text-left text-[15px] font-medium focus-visible:ring-2 pointer-coarse:min-h-11'

type Showing =
  | { window: 'record'; recording: Recording }
  | { window: 'rename'; folder: DecisionFolder }
  | { window: 'answer'; ids: readonly string[]; start?: AnswerStart }
  | { window: 'take-off'; decision: DecisionView; source: DecisionSourceView }
  | { window: 'attach' | 'correct' | 'history' | 'withdraw' | 'what-changed' | 'ask-again' | 'end' | 'say-over'; decision: DecisionView }

const windowOf = (action: Exclude<DecisionAction, 'remind' | 'takeBack' | 'holdsAgain' | 'yes' | 'unsure' | 'instead' | 'stillHolds'>, decision: DecisionView, mayRecord: boolean): Showing => {
  if (action === 'answer' || action === 'answerAfterAll' || action === 'wrong' || action === 'putRight') return { window: 'answer', ids: [decision.id], start: action === 'wrong' || action === 'putRight' ? 'wrong' : 'read' }
  if (action === 'decide') return { window: 'record', recording: { kind: 'answer', question: decision } }
  if (action === 'change') {
    if (!mayDecideAnew(decision, mayRecord)) return { window: 'correct', decision }
    return mayPutRight(decision) || decision.may.outdate || decision.may.sayOver ? { window: 'what-changed', decision } : { window: 'record', recording: { kind: 'change', earlier: decision } }
  }
  if (action === 'askAgain') return { window: 'ask-again', decision }
  return { window: action, decision }
}

export function DecisionsPanel({ projectId, collectionName, initial }: { projectId: string; /** Where a file uploaded here is read into. */ collectionName: string | undefined; initial: DecisionList | null }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const phone = usePhoneLayout()
  const log = useDecisions(projectId, initial)
  const words = useDecisionWords()
  const [query, setQuery] = useAddressQuery()
  const undecided = useSearchParams()?.has(DECISIONS_UNDECIDED_PARAM) ?? false
  const [filters, setFilters] = useState<DecisionFilters>(() => (undecided ? { ...NO_FILTERS, standing: ['open', 'unconfirmed'] } : NO_FILTERS))
  const filtering = isFiltering(filters)
  const { folder: named, opened: link, openFolder, show } = usePlace(projectId)
  const counted = useFolderCount()
  const [showing, setShowing] = useState<Showing | null>(null)
  const waiting = waitingForReader(log.decisions)
  const sentBack = sentBackToReader(log.decisions)
  useWaitingLink(log.rest === 'complete', () => {
    if (waiting.length > 0) setShowing({ window: 'answer', ids: waiting.map(({ id }) => id) })
    else if (sentBack.length > 0) show(sentBack[0], null)
  })

  const linked = log.decisions.find((decision) => leadsTo(link, decision))
  const opened = linked?.id ?? null
  const choices = filterChoices(log.decisions)
  const searching = query.trim() !== ''
  const across = searching || filtering
  const folders = log.folders.filter((one) => sizeOf(one) > 0)
  const lies = linked ? linked.folder : named
  const folder = (across && !linked) || lies === null ? null : (log.folders.find(({ name }) => name === lies) ?? (linked ? emptyFolder(lies) : null))
  const sections = readLog(log.decisions, { query, fits: (decision) => matchesFilters(decision, filters), past: filters.standing.length > 0 || (folder !== null && holdsOnlyPast(folder)) })
  const found = countRead(sections)
  const read = across ? sections : sections.filter((section) => section.folder === (folder?.name ?? null))
  const part = filters.part.length > 0 ? null : partSearched(query, choices.part)
  const readIds = new Set(read.flatMap(({ entries }) => entries.flatMap(({ decision, under }) => [decision.id, ...under.map(({ id }) => id)])))
  const forAll = part === null ? 0 : log.decisions.filter(({ id, standing, appliesTo }) => standing === 'confirmed' && appliesTo === null && !readIds.has(id)).length
  const names = log.folders.map(({ name }) => name)
  const scroller = usePageTurns(opened)
  const openById = (id: string): void => {
    const found = log.decisions.find((one) => one.id === id)
    if (found) show(found, null)
  }
  /** Searching and filtering are done in the list, so they lead out of an opened decision. */
  const toList = (): void => {
    if (linked) show(null, linked.folder)
  }
  const leaveTo = useCallback(
    (name: string | null): void => {
      setQuery('')
      setFilters(NO_FILTERS)
      openFolder(name)
    },
    [openFolder, setQuery]
  )
  const backToFound = useCallback((): void => show(null, null), [show])
  const search = (next: string): void => {
    setQuery(next)
    if (next.trim() !== '') toList()
  }
  const filter = (next: DecisionFilters): void => {
    setFilters(next)
    toList()
  }
  const asItStands = (decision: DecisionView): DecisionView => log.decisions.find(({ id }) => id === decision.id) ?? decision
  const close = (): void => setShowing(null)
  const narrowBy = (next: DecisionFilters): void => {
    setFilters(next)
    if (!isFiltering(next)) show(null, null)
  }
  const written = (decision: DecisionView): void => {
    log.put(decision)
    setQuery('')
    setFilters(NO_FILTERS)
    show(decision, decision.folder)
    void log.refresh()
  }
  const recorded = (decision: DecisionView): void => {
    written(decision)
    if (decision.standing === 'unconfirmed' && !decision.waitsForMe && decision.askedName) toast.success(t('nowAsked', { name: decision.askedName }))
  }
  const [sending, setSending] = useState<ReadonlyMap<string, DecisionAction>>(() => new Map())
  const atOnce = async <T,>(action: DecisionAction, { id }: DecisionView, write: () => Promise<T>, done: string | ((written: T) => string)): Promise<void> => {
    if (sending.has(id)) return
    setSending((was) => new Map(was).set(id, action))
    try {
      const written = await write()
      toast.success(typeof done === 'string' ? done : done(written))
    } catch (error) {
      toast.error(t(`refused.${refusalOf(error)}`))
    }
    await log.refresh().finally(() => setSending((was) => new Map([...was].filter(([one]) => one !== id))))
  }
  const takeBack = async (decision: DecisionView): Promise<void> => {
    const { statement } = decision
    if (decision.standing === 'outdated') {
      return atOnce('holdsAgain', decision, () => takeBackConfirmation(projectId, decision), ({ answered: [now] }) => t(now?.decision?.standing === 'confirmed' ? 'holdsAgain' : 'staysReplaced', { statement }))
    }
    const again = holdingAgain(log.decisions, decision).map(({ statement }) => t('quoted', { statement }))
    await atOnce('takeBack', decision, () => takeBackConfirmation(projectId, decision), again.length > 0 ? t('takenBackAndHolds', { count: again.length, statements: words.listed(again) }) : t('takenBack'))
  }
  const sayYes = async (decision: DecisionView): Promise<void> => {
    const given = stillReplacing(decision)
    const settled = decision.replaces.some(({ confirmed }) => confirmed)
    if (!settled && decision.may.replace && sameMatter(log.decisions, decision).length > 0) return setShowing({ window: 'answer', ids: [decision.id], start: 'yes' })
    await atOnce('yes', decision, () => answerDecisions(projectId, { answers: [{ decisionId: decision.id, revision: decision.revision, answer: 'yes', ...given }] }), t('answer.confirmed', { count: 1 }))
  }
  const sayInstead = (after: DecisionView): void => setShowing({ window: 'record', recording: { kind: 'new', folder: after.folder, after } })
  const act = (action: DecisionAction, decision: DecisionView): void => {
    if (action === 'yes') void sayYes(decision)
    else if (action === 'unsure') void atOnce(action, decision, () => sayUnsure(projectId, decision), t('answer.sentBack', { name: decision.createdByName ?? t('told.someone') }))
    else if (action === 'remind') void atOnce(action, decision, () => remindOfDecision(decision.id), t('reminded', { name: decision.askedName ?? '' }))
    else if (action === 'takeBack' || action === 'holdsAgain') void takeBack(decision)
    else if (action === 'stillHolds') void atOnce(action, decision, () => sayStillHolds(projectId, decision), t('stillHolds', { statement: decision.statement }))
    else if (action === 'instead') sayInstead(decision)
    else setShowing(windowOf(action, decision, log.mayRecord))
  }
  const record = (): void => setShowing({ window: 'record', recording: { kind: 'new', folder: linked ? null : (folder?.name ?? null) } })
  const recording = log.mayRecord && (
    <Button variant={phone ? 'default' : 'secondary'} size={phone ? 'default' : 'sm'} onClick={record} aria-label={phone ? t('record.title') : undefined} data-attr="decision-new" data-testid="decision-new">
      <Plus className="size-4" aria-hidden />
      {!phone && t('record.start')}
    </Button>
  )

  return (
    <div className="relative flex h-full min-h-0 flex-col" data-testid="decisions">
      {!(phone && linked) && (
        <ProjectSectionActions>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <DecisionsSearch phone={phone} query={query} onQuery={search} choices={choices} filters={filters} onFilters={filter} found={found} />
            {!phone && <div className="ml-auto flex shrink-0 items-center">{recording}</div>}
          </div>
        </ProjectSectionActions>
      )}
      <div ref={scroller} tabIndex={-1} className="outline-none! min-h-0 flex-1 overflow-y-auto">
        <div className="flex max-w-5xl flex-col gap-8 px-4 pt-4 pb-24 md:gap-10 md:px-8 md:pt-8">
          <p role="status" className="sr-only">
            {(searching || filtering) && log.load === 'ready' ? t('search.results', { count: found }) : ''}
          </p>
          {(folder || linked) && <OpenPlace folder={lies} number={linked?.number ?? null} count={folder && !linked ? counted(folder) : ''} onOpenFolder={leaveTo} onBackToFound={linked && across ? backToFound : null} />}
          {!linked && <ActiveFilters filters={filters} found={found} all={countRead(readLog(log.decisions, { query: '' }))} over={filters.standing.length > 0 ? 0 : log.decisions.filter((one) => one.standing !== 'not_decided' && isPast(one) && matchesFilters(one, filters)).length} onFilters={narrowBy} />}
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
          {log.load === 'ready' && linked && <DecisionPage key={linked.id} projectId={projectId} decision={linked} log={log.decisions} sending={sending.get(linked.id) ?? null} mayRecord={log.mayRecord} onAction={act} onTakeOff={(source, decision) => setShowing({ window: 'take-off', source, decision })} onOpen={openById} />}
          {log.load === 'ready' && !linked && (
            <>
              {log.rest === 'error' && <LoadError title={t('partial')} onRetry={log.refresh} />}
              {!across && !folder && (
                waiting.length > 0 && (
                <button
                  type="button"
                  className={LINE}
                  onClick={() => setShowing({ window: 'answer', ids: waiting.map(({ id }) => id) })}
                  data-attr="decisions-waiting"
                  data-testid="decisions-waiting"
                >
                  {t('waiting', { count: waiting.length })}
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              )
              )}
              {!across && !folder && (
                sentBack.length > 0 && (
                <button type="button" className={LINE} onClick={() => show(sentBack[0], null)} data-attr="decisions-sent-back" data-testid="decisions-sent-back">
                  {t('sentBack', { count: sentBack.length })}
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              )
              )}
              {!folder && !across && folders.length > 0 && <DecisionFolders phone={phone} folders={folders} onOpen={openFolder} onRename={log.leads ? (one) => setShowing({ window: 'rename', folder: one }) : null} />}
              {(link !== null || (lies !== null && !folder)) && !across && log.rest === 'complete' && (
                <p role="status" className="text-muted-foreground text-sm">
                  {t(link !== null ? 'refused.gone' : 'folders.unknown')}
                </p>
              )}
              {read.length === 0 && (across || folders.length === 0) && (
                <div className="flex flex-col items-center py-24 text-center" data-testid={searching ? 'decisions-no-match' : 'decisions-empty'}>
                  <p className="text-[17px] leading-6 font-medium">{searching ? t('search.none', { query }) : t(filtering ? 'filters.none' : 'empty.title')}</p>
                  {!searching && !filtering && log.mayRecord && <p className="text-muted-foreground text-sm">{t('empty.body')}</p>}
                </div>
              )}
              {part !== null && forAll > 0 && (
                <button
                  type="button"
                  className={LINE}
                  onClick={() => {
                    setQuery('')
                    setFilters({ ...filters, part: [part] })
                  }}
                  data-attr="decisions-whole-project"
                  data-testid="decisions-whole-project"
                >
                  {t('search.wholeProject', { count: forAll })}
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              )}
              {read.map((section) => (
                <FolderSection
                  key={section.folder ?? ''}
                  projectId={projectId}
                  section={section}
                  headed={across || (!folder && folders.length > 0)}
                  onOpen={(decision) => show(decision, null)}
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
      {phone && !linked && recording && <UploadFab inSheet={false}>{recording}</UploadFab>}
      <WhileOpen value={showing}>
        {(now, open) => {
          const window = { open, projectId, readAgain: log.refresh, onClose: close }
          if (now.window === 'record') return <RecordDialog {...window} collectionName={collectionName} recording={now.recording} decisions={log.decisions} folders={names} parts={choices.part} leads={log.leads} onRecorded={recorded} />
          if (now.window === 'rename') return <RenameFolderDialog {...window} folder={now.folder} folders={log.folders} onRenamed={(name) => folder && openFolder(name)} />
          if (now.window === 'answer') return <AnswerDialog {...window} ids={now.ids} start={now.start} decisions={log.decisions} names={namesOutside(log.decisions)} leads={log.leads} onInstead={log.mayRecord ? sayInstead : null} onOutOfSight={({ id, folder: from }) => opened === id && show(null, from)} onTakeBack={(decision) => void takeBack(decision)} />
          if (now.window === 'correct') return <CorrectDialog {...window} decision={asItStands(now.decision)} decisions={log.decisions} folders={names} parts={choices.part} onCorrected={written} />
          if (now.window === 'what-changed') {
            const { decision } = now
            return <WhatChangedDialog open={open} decision={decision} mayRecord={log.mayRecord} onDecidedAnew={() => setShowing({ window: 'record', recording: { kind: 'change', earlier: decision } })} onPutRight={() => setShowing({ window: 'correct', decision })} onOver={() => setShowing({ window: 'end', decision })} onSayOver={() => setShowing({ window: 'say-over', decision })} onClose={close} />
          }
          if (now.window === 'end') return <EndDialog {...window} decision={asItStands(now.decision)} decisions={log.decisions} onHoldsAgain={(ended) => void takeBack(ended)} />
          if (now.window === 'say-over') return <SayOverDialog {...window} decision={asItStands(now.decision)} />
          if (now.window === 'ask-again') return <AskAgainDialog {...window} decision={asItStands(now.decision)} />
          if (now.window === 'attach') return <AttachToDecision {...window} collectionName={collectionName} decision={asItStands(now.decision)} onAttached={written} />
          if (now.window === 'take-off') return <TakeOffDialog {...window} decision={asItStands(now.decision)} source={now.source} />
          if (now.window === 'withdraw') return <WithdrawDialog {...window} decision={asItStands(now.decision)} onWithdrawn={() => {
            toast.success(t('withdraw.done'))
            toList()
          }} />
          return <HistoryDialog open={open} projectId={projectId} decision={now.decision} onClose={close} />
        }}
      </WhileOpen>
    </div>
  )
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
