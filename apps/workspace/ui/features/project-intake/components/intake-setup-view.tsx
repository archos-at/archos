'use client'

import type { JSX, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Info, RefreshCw, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import {
  FileDropOverlay,
  useWindowDragGuard,
} from '@/features/documents/components/file-drop-overlay'
import { useFileDragDrop, type DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import type { FilingFolderSuggestion } from '@/features/documents/lib/filing-suggestions'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import type { IntakeDecision, IntakeView } from '@/lib/project-intake/types'
import type { ChangeBuilding } from './profile/buildings-card'
import { usePressed } from '../hooks/use-pressed'
import { CompletedNote } from './completed-note'
import { FinishedSheet } from './finished-sheet'
import { EvidenceProjectContext } from './evidence-chips'
import { dialogFacts } from './project/dialog-facts'
import { SETUP_MAIN_CLASS, SetupBar, SetupFooter, StepFooterProvider, useStepFooterChannel } from './setup-frame'
import { FilingStep } from './steps/filing-step'
import { ProfileStep } from './steps/profile-step'
import { ProjectStep } from './steps/project-step'
import type { ParticipantsClient } from '@/lib/projects/participants-client'
import { QuestionsStep } from './steps/questions-step'
import { UploadTray } from '@/features/documents/components/upload-tray'
import { uploadPhase } from '@/features/documents/upload-phase'
import { arrivedUploads } from '../lib/upload-groups'
import type { FilingUploads } from './filing/uploading-view'
import { questionRound } from '../lib/question-round'
import { stepAfterReading } from '../lib/setup-sheet'
import { ReadingStep } from './steps/reading-step'
import {
  SETUP_STEP_IDS,
  isSetupStepId,
  type SetupStepId,
  type SetupStepProps,
  type SetupStepSummary,
} from './steps/types'

export interface SetupUploads extends FilingUploads {
  onCancel: (id: string) => void
  onDismiss: (ids: string[]) => void
}

export interface IntakeSetupViewProps {
  view: IntakeView
  projectId: string
  projectName?: string
  busy: boolean
  stale: boolean
  canUpload: boolean
  uploading: boolean
  uploadsFailed?: boolean
  processing?: boolean
  uploads?: SetupUploads
  onFiles: (files: File[], info?: DropInfo) => void
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
  onChangeBuilding: ChangeBuilding
  onReread: () => void | Promise<void>
  onComplete: () => Promise<boolean>
  onRetry: () => void
  onRefresh?: () => Promise<void>
  filing?: { entries: readonly FilingFolderSuggestion[]; onSettled: () => void }
  children?: ReactNode
  participantsClient?: ParticipantsClient
  onStepShown?: (step: SetupStepId) => void
  heldStep?: SetupStepId
  onLeave?: () => void
}

export const SETUP_STEP_PARAM = 'setup'

function hasNoDocuments(view: IntakeView): boolean {
  return view.counts.documentsRead + view.counts.unreadDocuments === 0
}

function hasFoundNothing(view: IntakeView): boolean {
  return view.counts.suggested === 0 && view.groups.every((group) => group.items.length === 0)
}

export function resumeSetupStep(view: IntakeView): SetupStepId {
  if (view.setupStep === 'reading' && view.status === 'ready') return stepAfterReading(view)
  return view.setupStep ?? defaultSetupStep(view)
}

export function defaultSetupStep(view: IntakeView): SetupStepId {
  if (view.status === 'completed') return 'profile'
  if (hasNoDocuments(view)) return 'project'
  if (view.status !== 'ready' && hasFoundNothing(view)) return 'reading'
  return stepAfterReading(view)
}

export function setupStepSummaries(
  view: IntakeView,
  tShell: Translator,
  locale: string,
  arrival?: { arrived: number; total: number }
): SetupStepSummary[] {
  const { counts } = view
  const total = counts.documentsRead + counts.unreadDocuments
  const finished = view.status === 'completed'
  const readingNote = (): string | undefined => {
    if (view.status === 'reading') {
      const { documentsOpened, documentsTotal } = view.readingProgress
      return tShell('notes.readOf', { read: documentsOpened, total: documentsTotal })
    }
    if (view.status === 'failed') return tShell('notes.failed')
    return counts.documentsRead > 0 ? tShell('notes.read', { count: counts.documentsRead }) : undefined
  }
  const openQuestions = questionRound(view).openIds.length
  const profileNote = (): string | undefined => {
    if (finished) return tShell('notes.done')
    return counts.suggested > 0 ? tShell('notes.values', { count: counts.suggested }) : undefined
  }
  return [
    { id: 'project', open: false },
    {
      id: 'filing',
      note: arrival ? tShell('notes.arrivedOf', { arrived: arrival.arrived.toLocaleString(locale), total: arrival.total.toLocaleString(locale) }) : total > 0 ? tShell('notes.documents', { count: total }) : undefined,
      open: total === 0 && !finished,
    },
    { id: 'reading', note: readingNote(), open: false },
    {
      id: 'questions',
      note: openQuestions > 0 ? tShell('notes.open', { count: openQuestions }) : undefined,
      open: openQuestions > 0,
    },
    {
      id: 'profile',
      note: profileNote(),
      open: !finished && counts.suggested > 0,
    },
  ]
}

function useSetupStep(
  view: IntakeView,
  heldStep: SetupStepId | undefined
): [SetupStepId, (next: SetupStepId) => void] {
  const searchParams = useSearchParams()
  const fromUrl = searchParams?.get(SETUP_STEP_PARAM)
  const [resumed] = useState<SetupStepId>(() => resumeSetupStep(view))
  const step = isSetupStepId(fromUrl) ? fromUrl : (heldStep ?? resumed)
  const go = (next: SetupStepId): void => {
    if (next === step) return
    const url = new URL(window.location.href)
    url.searchParams.set(SETUP_STEP_PARAM, next)
    url.searchParams.delete('drop')
    window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }
  return [step, go]
}

const DISMISS_AFTER_MS = 6_000

function useDismissArrived(uploads: SetupUploads | undefined): void {
  const files = uploads?.files ?? []
  const done = files.length > 0 && files.every((file) => ['ready', 'stored', 'canceled'].includes(uploadPhase(file)))
  const latest = useRef(uploads)
  useEffect(() => {
    latest.current = uploads
  })
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => latest.current?.onDismiss(latest.current.files.map((file) => file.id)), DISMISS_AFTER_MS)
    return () => clearTimeout(timer)
  }, [done])
}

export function IntakeSetupView({
  view,
  projectId,
  projectName,
  busy,
  stale,
  canUpload,
  uploading,
  uploadsFailed,
  processing = false,
  uploads,
  onFiles,
  onDecide,
  onChangeBuilding,
  onReread,
  onComplete,
  onRetry,
  onRefresh,
  filing,
  children,
  participantsClient,
  onStepShown,
  heldStep,
  onLeave,
}: IntakeSetupViewProps): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const t = useTranslations(projectIntakeCopy)
  const { locale } = useLocale()
  const finished = view.status === 'completed'
  const dropping = canUpload && !finished
  const [step, go] = useSetupStep(view, heldStep)
  const { isDragging, isUnsupportedDrag, dragHandlers } = useFileDragDrop({
    onDrop: onFiles,
    disabled: !dropping || step === 'filing',
    acceptZip: true,
  })
  useWindowDragGuard()
  const top = useRef<HTMLElement>(null)
  const footer = useStepFooterChannel()
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    top.current?.scrollTo?.({ top: 0 })
  }, [step])
  useEffect(() => {
    onStepShown?.(step)
  }, [onStepShown, step])

  const failedElsewhere = view.status === 'failed' && step !== 'reading'
  const index = SETUP_STEP_IDS.indexOf(step)
  const next = SETUP_STEP_IDS[index + 1]
  const summaries = setupStepSummaries(view, tShell, locale, uploading && uploads ? arrivedUploads(uploads.files) : undefined)
  const uploadTrouble = uploads?.files.some((file) => file.status === 'failed' || file.status === 'held') ?? false
  const listsUploads = step === 'filing' && uploading
  useDismissArrived(uploads)
  const stepProps: SetupStepProps = {
    view,
    projectId,
    busy,
    canDecide: view.canDecide && (!finished || step === 'questions'),
    canUpload: dropping,
    uploading,
    onDecide,
    onFiles,
    onReread,
    onRefresh,
    onNext: next ? () => go(next) : undefined,
    onGoTo: go,
    onLeave,
  }

  return (
    <EvidenceProjectContext.Provider value={projectId}>
      <StepFooterProvider value={footer.channel}>
        <div
          className="bg-background relative flex h-full min-h-0 flex-1 flex-col md:flex-row"
          data-testid="intake-setup"
          data-status={view.status}
          data-step={step}
          {...dragHandlers}
        >
          <FileDropOverlay
            show={isDragging}
            isUnsupported={isUnsupportedDrag}
            uploadLabel={t('upload.dropOverlay')}
            unsupportedLabel={t('upload.unsupportedOverlay')}
            testId="intake-drop-overlay"
          />

          <SetupBar
            projectId={projectId}
            projectName={projectName}
            address={dialogFacts(view).address}
            finished={finished}
            step={step}
            summaries={summaries}
            progress={footer.progress ?? undefined}
            onGoTo={go}
            onLeave={onLeave}
          />

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <main
            ref={top}
            className={SETUP_MAIN_CLASS}
            aria-label={tShell(`steps.${step}`)}
          >
            {(stale || (!view.canDecide && !finished) || (finished && step !== 'profile') || failedElsewhere) && (
              <div className="mx-auto mb-6 w-full max-w-[1040px] space-y-3">
                {stale && (
                  <Alert variant="destructive">
                    <TriangleAlert aria-hidden />
                    <AlertDescription className="text-current">
                      <p>{t('errors.load')}</p>
                      <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
                        {t('errors.retry')}
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}
                {!view.canDecide && !finished && (
                  <Alert role="status">
                    <Info aria-hidden />
                    <AlertDescription>{t('header.readOnly')}</AlertDescription>
                  </Alert>
                )}
                {finished && step !== 'profile' && <CompletedNote view={view} onAnswer={step === 'questions' ? undefined : () => go('questions')} />}
                {failedElsewhere && (
                  <FailedReading canRetry={view.canDecide} busy={busy} onReread={onReread} />
                )}
              </div>
            )}

            {uploads && uploadTrouble && !listsUploads && (
              <div className="mx-auto mb-6 w-full max-w-[1040px]">
                <UploadTray {...uploads} files={[...uploads.files]} className="rounded-surface shadow-xs" />
              </div>
            )}
            {children && <div className="mx-auto mb-6 w-full max-w-[1040px] empty:hidden">{children}</div>}

            {step === 'project' && <ProjectStep {...stepProps} client={participantsClient} />}
            {step === 'filing' && (
              <FilingStep {...stepProps} processing={processing} uploadsFailed={uploadsFailed} uploads={uploads} filing={filing} />
            )}
            {step === 'reading' && <ReadingStep {...stepProps} />}
            {step === 'questions' && <QuestionsStep {...stepProps} />}
            {step === 'profile' && finished && <FinishedSheet view={view} projectName={projectName} onAnswer={() => go('questions')} />}
            {step === 'profile' && !finished && <ProfileStep {...stepProps} onComplete={onComplete} onChangeBuilding={onChangeBuilding} />}
          </main>

          <SetupFooter
            step={step}
            progress={footer.progress}
            ownsPrimary={footer.ownsPrimary}
            slotRef={footer.slotRef}
            onNext={stepProps.onNext}
          />
          </div>
        </div>
      </StepFooterProvider>
    </EvidenceProjectContext.Provider>
  )
}

function FailedReading({
  canRetry,
  busy,
  onReread,
}: {
  canRetry: boolean
  busy: boolean
  onReread: () => void | Promise<void>
}): JSX.Element {
  const t = useTranslations(projectIntakeCopy)
  const [retrying, retry] = usePressed()
  return (
    <Alert variant="destructive" data-testid="intake-failed">
      <TriangleAlert aria-hidden />
      <AlertTitle>{t('header.failedTitle')}</AlertTitle>
      <AlertDescription>
        <p>{t('header.failed')}</p>
        {canRetry && (
          <BusyButton
            type="button"
            size="sm"
            variant="secondary"
            className="mt-2"
            icon={<RefreshCw aria-hidden />}
            busy={retrying}
            blocked={busy}
            busyLabel={t('busy.reread')}
            aria-label={t('header.retryAria')}
            onClick={() => retry(async () => onReread())}
          >
            {t('header.reread')}
          </BusyButton>
        )}
      </AlertDescription>
    </Alert>
  )
}
