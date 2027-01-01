'use client'

import { useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { Check, FolderInput, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { PresentRows } from '@/components/motion/presence-list'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { SuggestionActions, SuggestionButton, SuggestionPanel, SuggestionPanelLine } from '@/components/ui/suggestion-panel'
import { NameConflictDialog, uploadConflictRow, useNameConflictPrompt } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { isKeepRunWorking, STOPPED_BY_PERSON, type KeepRunView } from '@/lib/file-server/keep-runs/types'
import { useCopyRuns } from '../hooks/use-copy-runs'
import { useTellCopied } from '../hooks/use-tell-copied'
import { lastStep, stepsBelowMount } from '../lib/address'
import type { CopyRuns as Store } from '../lib/copy-runs'
import { byStatus, copiedHref, hasFailed, mayUndoAll, newCopies, problemWord } from '../lib/keeping'
import { takeBack } from '../lib/take-back'

export interface CopyRunsProps {
  projectId: string
  /** On the project's own files there is nothing to go and see. */
  onFiles?: boolean
}

/** The copies of many files this person has going, or that ended and were not put away yet. */
export function CopyRuns({ projectId, onFiles = false }: CopyRunsProps): JSX.Element {
  const { runs, store } = useCopyRuns(projectId)
  return (
    <div className="flex flex-col" data-testid="copy-runs">
      <PresentRows>
        {runs.map((run) => (
          <div key={run.id} className="pb-3">
            <SuggestionPanel data-testid="copy-run" data-status={run.status}>
              {isKeepRunWorking(run) ? <Going run={run} store={store} /> : <Ended projectId={projectId} onFiles={onFiles} run={run} store={store} />}
            </SuggestionPanel>
          </div>
        ))}
      </PresentRows>
    </div>
  )
}

interface RunProps {
  run: KeepRunView
  store: Store
}

function useAct(): { busy: boolean; act: (work: () => Promise<unknown>) => void } {
  const t = useTranslations(fileServerCopy)
  const [busy, setBusy] = useState(false)
  const act = (work: () => Promise<unknown>): void => {
    setBusy(true)
    work()
      .catch(() => toast.error(t('run.failed')))
      .finally(() => setBusy(false))
  }
  return { busy, act }
}

function Going({ run, store }: RunProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const { busy, act } = useAct()
  const progress = { done: count(run.done), total: count(run.total) }
  const name = run.folder ? t('run.copyingFolder', { ...progress, name: lastStep(run.folder) }) : t('run.copying', progress)
  return (
    <SuggestionPanelLine>
      <div className="min-w-0 flex-1">
        <p role="status" className="text-foreground font-medium [overflow-wrap:anywhere]">
          {name}
        </p>
        <p className="text-muted-foreground mt-0.5">{t(run.problem ? 'run.waiting' : 'run.goesOn')}</p>
      </div>
      <SuggestionActions>
        <SuggestionButton variant="ghost" disabled={busy} onClick={() => act(() => store.stop(run.id))} data-attr="copy-run-stop" data-testid="copy-run-stop">
          {t('run.stop')}
        </SuggestionButton>
      </SuggestionActions>
      <Progress className="mt-1 h-1 basis-full" value={run.total === 0 ? 0 : (run.done / run.total) * 100} aria-label={name} />
    </SuggestionPanelLine>
  )
}

function whyNot({ status, problem }: KeepRunView): 'run.why.away' | 'run.why.full' | 'run.why.person' | 'run.why.other' | null {
  if (status === 'copied') return null
  if (problem === STOPPED_BY_PERSON) return 'run.why.person'
  const word = problemWord(problem ?? undefined)
  return word === 'away' || word === 'full' ? `run.why.${word}` : 'run.why.other'
}

function Ended({ projectId, onFiles, run, store }: RunProps & Required<CopyRunsProps>): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const router = useRouter()
  const { say, describe } = useTellCopied()
  const { busy, act } = useAct()
  const conflicts = useNameConflictPrompt()
  const { kept: plain, new_version: updated } = byStatus(run.files)
  const kept = newCopies(run.files)
  const taken = run.files.flatMap(({ path, conflict }) => (conflict ? [uploadConflictRow({ key: path, path: stepsBelowMount(path).join('/'), name: conflict.name }, conflict)] : []))
  const why = whyNot(run)
  const now = [...plain, ...updated]
  const told = say(now.length > 0 ? now : run.files)
  const left = say(run.files.filter(({ status }) => status === 'failed'))
  const isTrouble = why !== null || hasFailed(run.files)
  const Icon = isTrouble ? TriangleAlert : taken.length > 0 ? FolderInput : Check

  const settleNames = async (): Promise<void> => {
    const answer = await conflicts.ask({ operation: 'copy', folderName: t('place.files'), rows: taken })
    if (!answer) return
    await store.goOn(run.id, { choices: taken.map(({ key }) => ({ path: key, choice: answer.get(key) ?? 'skip' })) })
  }

  const undo = async (): Promise<void> => {
    const gone = await takeBack(kept.flatMap(({ documentId }) => documentId ?? []))
    notifyDocumentsChanged()
    if (gone.size > 0) toast.success(t('place.undone', { count: gone.size, name: kept[0].name }))
    if (gone.size < kept.length) toast.error(t('place.undoFailed', { count: kept.length - gone.size }))
    else await store.forget(run.id)
  }

  return (
    <>
      <SuggestionPanelLine>
        <Icon className={isTrouble ? 'text-warning size-3.5 shrink-0' : 'text-muted-foreground size-3.5 shrink-0'} aria-hidden />
        <div className="min-w-0 flex-[1_1_14rem]" role="status">
          <p className="text-foreground font-medium [overflow-wrap:anywhere]">{why ? t('run.stopped', { done: count(run.done), total: count(run.total) }) : told || t('run.nothing')}</p>
          <p className="text-muted-foreground mt-0.5 [overflow-wrap:anywhere]">{[why && t(why), taken.length > 0 && t('run.taken', { count: taken.length }), !why && taken.length === 0 && describe(run.files), !why && now.length > 0 && left].filter(Boolean).join(' ')}</p>
        </div>
        <SuggestionActions>
          {run.left > 0 && (
            <SuggestionButton disabled={busy} onClick={() => act(() => store.goOn(run.id))} data-attr="copy-run-rest" data-testid="copy-run-rest">
              {t(why ? 'run.rest' : 'run.again', { count: run.left, formatted: count(run.left) })}
            </SuggestionButton>
          )}
          {taken.length > 0 && (
            <SuggestionButton variant={run.left > 0 ? 'secondary' : 'default'} disabled={busy} onClick={() => act(settleNames)} data-attr="copy-run-names" data-testid="copy-run-names">
              {t('run.decide')}
            </SuggestionButton>
          )}
          {!onFiles && taken.length === 0 && now.length > 0 && (
            <SuggestionButton variant="secondary" onClick={() => router.push(copiedHref(projectId, run.files, run.folderId))} data-attr="copy-run-show">
              {t('place.show')}
            </SuggestionButton>
          )}
          {kept.length > 0 && (
            <SuggestionButton variant="ghost" disabled={busy} onClick={() => act(undo)} data-attr="copy-run-undo" data-testid="copy-run-undo">
              {!mayUndoAll(run.files) ? t('run.undoNew', { count: kept.length, formatted: count(kept.length) }) : t('place.undo')}
            </SuggestionButton>
          )}
          <Button type="button" variant="ghost" size="icon-sm" className="touch-target size-7" disabled={busy} onClick={() => act(() => store.forget(run.id))} aria-label={t('run.close')} data-attr="copy-run-close" data-testid="copy-run-close">
            <X aria-hidden />
          </Button>
        </SuggestionActions>
      </SuggestionPanelLine>
      <NameConflictDialog prompt={conflicts} />
    </>
  )
}
