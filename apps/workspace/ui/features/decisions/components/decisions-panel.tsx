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
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { remindOfDecision, takeBackConfirmation } from '@/lib/project-decisions/client'
import { DECISIONS_WAITING_PARAM } from '@/lib/project-decisions/href'
import type { DecisionSourceView, DecisionView } from '@/lib/project-decisions/view'
import type { DecisionFolder, DecisionList } from '@/lib/project-decisions/wire'
import { useDecisions } from '../hooks/use-decisions'
import { useFocusAfterMove } from '../hooks/use-focus-after-move'
import { leadsTo, usePlace } from '../hooks/use-place'
import { filterChoices, isFiltering, matchesFilters, NO_FILTERS, partSearched, type DecisionFilters } from '../lib/filters'
import { emptyFolder, holdsOnlyPast, sizeOf } from '../lib/folders'
import { refusalOf } from '../lib/refusals'
import { countRead, holdingAgain, readLog, namesOutside, waitingForReader } from '../lib/log'
import { useDecisionWords } from '../lib/use-decision-words'
import { AnswerDialog } from './answer-dialog'
import { AttachToDecision } from './attach-to-decision'
import { CorrectDialog } from './correct-dialog'
import type { DecisionAction } from './decision-sentence'
import { FolderSection } from './folder-section'
import { ActiveFilters, DecisionsSearch } from './decisions-search'
import { DecisionFolders, useFolderCount } from './decision-folders'
import { HistoryDialog } from './history-dialog'
import { OpenFolder } from './open-folder'
import { RecordDialog, type Recording } from './record-dialog'
import { RenameFolderDialog } from './rename-folder-dialog'
import { TakeOffDialog } from './take-off-dialog'
import { WithdrawDialog } from './withdraw-dialog'

const LINE = 'focus-visible:ring-ring/60 flex min-h-8 items-center gap-1 self-start rounded-control text-left text-[15px] font-medium focus-visible:ring-2 pointer-coarse:min-h-11'

type Showing =
  | { window: 'record'; recording: Recording }
  | { window: 'rename'; folder: DecisionFolder }
  | { window: 'answer'; ids: readonly string[] }
  | { window: 'take-off'; decision: DecisionView; source: DecisionSourceView }
  | { window: 'attach' | 'correct' | 'history' | 'withdraw'; decision: DecisionView }

const windowOf = (action: Exclude<DecisionAction, 'remind' | 'takeBack'>, decision: DecisionView): Showing => {
  if (action === 'answer') return { window: 'answer', ids: [decision.id] }
  if (action === 'decide') return { window: 'record', recording: { kind: 'answer', question: decision } }
  if (action === 'change') return { window: 'record', recording: { kind: 'change', earlier: decision } }
  return { window: action, decision }
}

export function DecisionsPanel({ projectId, collectionName, initial }: { projectId: string; /** Where a file uploaded here is read into. */ collectionName: string | undefined; initial: DecisionList | null }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const phone = usePhoneLayout()
  const log = useDecisions(projectId, initial)
  const keepFocus = useFocusAfterMove(log.decisions)
  const words = useDecisionWords()
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState(NO_FILTERS)
  const filtering = isFiltering(filters)
  const { folder: named, opened: link, openFolder, show } = usePlace(projectId)
  const counted = useFolderCount()
  const [showing, setShowing] = useState<Showing | null>(null)
  const waiting = waitingForReader(log.decisions)
  useWaitingLink(log.rest === 'complete', () => waiting.length > 0 && setShowing({ window: 'answer', ids: waiting.map(({ id }) => id) }))

  const linked = log.decisions.find((decision) => leadsTo(link, decision))
  const opened = linked?.id ?? null
  const choices = filterChoices(log.decisions)
  const searching = query.trim() !== ''
  const across = searching || filtering
  const folders = log.folders.filter((one) => sizeOf(one) > 0)
  const lies = linked ? linked.folder : named
  const folder = across || lies === null ? null : (log.folders.find(({ name }) => name === lies) ?? (linked ? emptyFolder(lies) : null))
  const sections = readLog(log.decisions, { query, openedId: opened, fits: (decision) => matchesFilters(decision, filters), past: filters.standing.length > 0 || (folder !== null && holdsOnlyPast(folder)) })
  const found = countRead(sections)
  const read = across ? sections : sections.filter((section) => section.folder === (folder?.name ?? null))
  const part = filters.part.length > 0 ? null : partSearched(query, choices.part)
  const readIds = new Set(read.flatMap(({ entries }) => entries.flatMap(({ decision, under }) => [decision.id, ...under.map(({ id }) => id)])))
  const forAll = part === null ? 0 : log.decisions.filter(({ id, standing, appliesTo }) => standing === 'confirmed' && appliesTo === null && !readIds.has(id)).length
  const names = log.folders.map(({ name }) => name)
  const leaveFolder = useCallback(() => openFolder(null), [openFolder])
  const open = (decision: DecisionView | null): void => show(decision, linked?.folder ?? null)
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
  const atOnce = async (write: () => Promise<unknown>, done: string): Promise<void> => {
    try {
      await write()
      toast.success(done)
    } catch (error) {
      toast.error(t(`refused.${refusalOf(error)}`))
    }
    void log.refresh()
  }
  const takeBack = async (decision: DecisionView): Promise<void> => {
    const again = holdingAgain(log.decisions, decision).map(({ statement }) => t('quoted', { statement }))
    keepFocus(decision)
    await atOnce(() => takeBackConfirmation(projectId, decision), again.length > 0 ? t('takenBackAndHolds', { count: again.length, statements: words.listed(again) }) : t('takenBack'))
  }
  const act = (action: DecisionAction, decision: DecisionView): void => {
    if (action === 'remind') void atOnce(() => remindOfDecision(decision.id), t('reminded', { name: decision.askedName ?? '' }))
    else if (action === 'takeBack') void takeBack(decision)
    else setShowing(windowOf(action, decision))
  }
  const record = (): void => setShowing({ window: 'record', recording: { kind: 'new', folder: folder?.name ?? null } })
  const recording = log.mayRecord && (
    <Button variant={phone ? 'default' : 'secondary'} size="default" onClick={record} aria-label={phone ? t('record.title') : undefined} data-attr="decision-new" data-testid="decision-new">
      <Plus className="size-4" aria-hidden />
      {!phone && t('record.start')}
    </Button>
  )

  return (
    <div className="relative flex h-full min-h-0 flex-col" data-testid="decisions">
      <ProjectSectionActions>
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <DecisionsSearch phone={phone} query={query} onQuery={setQuery} choices={choices} filters={filters} onFilters={setFilters} found={found} />
          {!phone && <div className="ml-auto flex shrink-0 items-center">{recording}</div>}
        </div>
      </ProjectSectionActions>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex max-w-5xl flex-col gap-8 px-4 pt-4 pb-24 md:gap-10 md:px-8 md:pt-8">
          <p role="status" className="sr-only">
            {(searching || filtering) && log.load === 'ready' ? t('search.results', { count: found }) : ''}
          </p>
          {folder && <OpenFolder name={folder.name} count={counted(folder)} onLeave={leaveFolder} />}
          <ActiveFilters filters={filters} found={found} all={countRead(readLog(log.decisions, { query: '', openedId: null }))} onFilters={narrowBy} />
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
              {waiting.length > 0 && !across && !folder && (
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
              )}
              {!folder && !across && folders.length > 0 && <DecisionFolders phone={phone} folders={folders} onOpen={openFolder} onRename={log.leads ? (one) => setShowing({ window: 'rename', folder: one }) : null} />}
              {link !== null && !linked && !across && log.rest === 'complete' && (
                <p role="status" className="text-muted-foreground text-sm">
                  {t('refused.gone')}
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
                  heading={across ? 'beside' : folder || folders.length === 0 ? 'none' : 'above'}
                  opened={opened}
                  mayRecord={log.mayRecord}
                  dated={filters.when.length + filters.decider.length > 0}
                  asking={filters.standing.includes('unconfirmed')}
                  onOpen={open}
                  onAction={act}
                  onTakeOff={(source, decision) => setShowing({ window: 'take-off', source, decision })}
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
      {phone && recording && <UploadFab inSheet={false}>{recording}</UploadFab>}
      <WhileOpen value={showing}>
        {(now, open) => {
          const window = { open, projectId, readAgain: log.refresh, onClose: close }
          if (now.window === 'record') return <RecordDialog {...window} collectionName={collectionName} recording={now.recording} decisions={log.decisions} folders={names} parts={choices.part} leads={log.leads} onRecorded={written} />
          if (now.window === 'rename') return <RenameFolderDialog {...window} folder={now.folder} folders={log.folders} onRenamed={(name) => folder && openFolder(name)} />
          if (now.window === 'answer') return <AnswerDialog {...window} ids={now.ids} decisions={log.decisions} names={namesOutside(log.decisions)} leads={log.leads} onOutdated={log.mayRecord ? (earlier) => setShowing({ window: 'record', recording: { kind: 'change', earlier } }) : null} onOutOfSight={({ id, folder: from }) => opened === id && show(null, from)} onTakeBack={(decision) => void takeBack(decision)} />
          if (now.window === 'correct') return <CorrectDialog {...window} decision={asItStands(now.decision)} decisions={log.decisions} folders={names} parts={choices.part} onCorrected={written} />
          if (now.window === 'attach') return <AttachToDecision {...window} collectionName={collectionName} decision={asItStands(now.decision)} onAttached={written} />
          if (now.window === 'take-off') return <TakeOffDialog {...window} decision={asItStands(now.decision)} source={now.source} />
          if (now.window === 'withdraw') return <WithdrawDialog {...window} decision={asItStands(now.decision)} />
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
