'use client'

import type { JSX, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Info, RefreshCw, TriangleAlert } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import {
  FileDropOverlay,
  useWindowDragGuard,
} from '@/features/documents/components/file-drop-overlay'
import { useFileDragDrop, type DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { isFolderUpload } from '@/features/documents'
import type { FilingFolderSuggestion } from '@/features/documents/lib/filing-suggestions'
import { useTranslations, type Translator } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import type { IntakeDecision, IntakeStart, IntakeView } from '@/lib/project-intake/types'
import type { ChangeBuilding } from './profile/buildings-card'
import { useArrivesOnChange } from '../hooks/use-arrives-on-change'
import { usePressed } from '../hooks/use-pressed'
import { CompletedNote } from './completed-note'
import { EvidenceProjectContext } from './evidence-chips'
import { DoneFooter, DoneStep } from './done/done-step'
import { projectChatHref } from './reading/reading-chat-band'
import { SetupClose, SetupFooter, SetupHeader, SetupRail, StepFooterProvider, useStepFooterChannel } from './setup-frame'
import { FilingStep } from './steps/filing-step'
import { ProfileStep } from './steps/profile-step'
import { ProjectStep } from './steps/project-step'
import type { ParticipantsClient } from '@/lib/projects/participants-client'
import { QuestionsStep } from './steps/questions-step'
import type { Arrival as ArrivedFiles } from '../lib/arrived-files'
import { questionRound } from '../lib/question-round'
import { ReadingStep } from './steps/reading-step'
import {
  SETUP_STEP_IDS,
  isSetupStepId,
  type SetupStepId,
  type SetupStepProps,
  type SetupStepSummary,
} from './steps/types'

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
  onFiles: (files: File[], info?: DropInfo) => void
  droppedFolder?: File[] | null
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
  onChangeBuilding: ChangeBuilding
  onReread: () => void | Promise<void>
  onComplete: () => Promise<boolean>
  onRetry: () => void
  onRefresh?: () => Promise<void>
  filing?: { entries: readonly FilingFolderSuggestion[]; onSettled: () => void }
  /** The files on their way: beside the progress while they upload, above the step otherwise. */
  tray?: ReactNode
  arrival?: ArrivedFiles
  children?: ReactNode
  participantsClient?: ParticipantsClient
  onStepShown?: (step: SetupStepId) => void
  heldStep?: SetupStepId
  onLeave?: () => void
  onAsk?: (question: string) => void
}

export const SETUP_STEP_PARAM = 'setup'

function hasNoDocuments(view: IntakeView): boolean {
  return view.counts.documentsRead + view.counts.unreadDocuments === 0
}

function hasFoundNothing(view: IntakeView): boolean {
  return view.counts.suggested === 0 && view.groups.every((group) => group.items.length === 0)
}

export function resumeSetupStep(view: IntakeView): SetupStepId {
  return view.setupStep ?? defaultSetupStep(view)
}

export function defaultSetupStep(view: IntakeView): SetupStepId {
  if (view.status === 'completed') return 'profile'
  if (hasNoDocuments(view)) return 'filing'
  if (view.status !== 'ready' && hasFoundNothing(view)) return 'reading'
  if (questionRound(view).entries.length > 0) return 'questions'
  return 'profile'
}

export function setupStepSummaries(view: IntakeView, tShell: Translator): SetupStepSummary[] {
  const { counts } = view
  const total = counts.documentsRead + counts.unreadDocuments + (counts.filedUnread ?? 0)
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
      note: total > 0 ? tShell('notes.documents', { count: total }) : undefined,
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
  onFiles,
  droppedFolder = null,
  onDecide,
  onChangeBuilding,
  onReread,
  onComplete,
  onRetry,
  onRefresh,
  filing,
  tray,
  arrival,
  children,
  participantsClient,
  onStepShown,
  heldStep,
  onLeave,
  onAsk,
}: IntakeSetupViewProps): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const t = useTranslations(projectIntakeCopy)
  const finished = view.status === 'completed'
  const dropping = canUpload && !finished
  const [asked, go] = useSetupStep(view, heldStep)
  const router = useRouter()
  const profileOnly = finished && view.mode !== 'closing'
  const [justFinished, setJustFinished] = useState<{ starters: IntakeStart['starters'] } | null>(null)
  const done = profileOnly ? justFinished : null
  const step = profileOnly ? 'profile' : asked
  const finish = async (): Promise<boolean> => {
    const starters = view.start?.starters ?? []
    if (!(await onComplete())) return false
    setJustFinished({ starters })
    return true
  }
  const leave = onLeave ?? (() => router.push(projectChatHref(projectId)))
  // A whole folder is chosen from in the filing step first, wherever it was dropped or picked.
  const [folder, setFolder] = useState<File[] | null>(null)
  const chooseFrom = (files: File[]): void => {
    setFolder(files)
    go('filing')
  }
  const seenDrop = useRef<File[] | null>(null)
  useEffect(() => {
    if (!droppedFolder || droppedFolder === seenDrop.current) return
    seenDrop.current = droppedFolder
    chooseFrom(droppedFolder)
  })
  const takeFiles = (files: File[], info?: DropInfo): void => {
    if (isFolderUpload(files)) chooseFrom(files)
    else onFiles(files, info)
  }
  const { isDragging, isUnsupportedDrag, dragHandlers } = useFileDragDrop({
    onDrop: takeFiles,
    disabled: !dropping || step === 'filing',
    acceptZip: true,
    projectFolder: true,
  })
  useWindowDragGuard()
  const top = useRef<HTMLElement>(null)
  const footer = useStepFooterChannel()
  const shown = useRef<SetupStepId | 'done'>(step)
  useEffect(() => {
    const now = done ? 'done' : step
    if (shown.current === now) return
    shown.current = now
    top.current?.scrollTo?.({ top: 0 })
  }, [done, step])
  useEffect(() => {
    onStepShown?.(step)
  }, [onStepShown, step])

  const failedElsewhere = view.status === 'failed' && step !== 'reading'
  const showing = done ? 'done' : step
  const arrives = useArrivesOnChange(showing)
  const index = SETUP_STEP_IDS.indexOf(step)
  const next = SETUP_STEP_IDS[index + 1]
  const summaries = setupStepSummaries(view, tShell)
  const stepProps: SetupStepProps = {
    view,
    projectId,
    busy,
    canDecide: view.canDecide && (!finished || profileOnly || step === 'questions'),
    canUpload: dropping,
    uploading,
    onDecide,
    onFiles: step === 'filing' ? onFiles : takeFiles,
    onReread,
    onRefresh,
    onNext: next ? () => go(next) : undefined,
    onGoTo: go,
    onLeave,
  }
  const uploadStep = step === 'filing' && uploading

  return (
    <EvidenceProjectContext.Provider value={projectId}>
      <StepFooterProvider value={footer.channel}>
        <div
          className="bg-background relative flex h-full min-h-0 flex-1 flex-col lg:flex-row"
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

          <SetupRail
            projectId={projectId}
            projectName={projectName}
            address={view.readingProgress.site.address ?? view.readingProgress.site.municipality}
            step={profileOnly ? null : step}
            summaries={summaries}
            onGoTo={go}
            onLeave={onLeave}
          />
          <SetupClose projectId={projectId} onLeave={onLeave} headless={profileOnly} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {!profileOnly && (
              <SetupHeader
                projectId={projectId}
                step={step}
                summaries={summaries}
                progress={footer.progress ?? undefined}
                onGoTo={go}
                onLeave={onLeave}
              />
            )}

            <main
              ref={top}
              className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-6 md:px-9 md:pt-8"
              aria-label={done ? tShell('sheet.title', { project: projectName ?? '' }) : tShell(`steps.${step}`)}
            >
              <div className="flex flex-col lg:pr-10 [&>*]:mb-3 [&>*:last-child]:mb-6">
                <Arrival>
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
                </Arrival>
                <Arrival>
                  {!view.canDecide && !finished && (
                    <Alert role="status">
                      <Info aria-hidden />
                      <AlertDescription>{t('header.readOnly')}</AlertDescription>
                    </Alert>
                  )}
                </Arrival>
                <Arrival>
                  {finished && !profileOnly && <CompletedNote view={view} onAnswer={step === 'questions' ? undefined : () => go('questions')} />}
                </Arrival>
                {failedElsewhere && <FailedReading canRetry={view.canDecide} busy={busy} onReread={onReread} />}
              </div>

              {children}
              {!uploadStep && !done && tray ? <div className="mb-6 flex flex-col lg:pr-10">{tray}</div> : null}

              <div key={showing} className={arrives}>
                {step === 'project' && <ProjectStep {...stepProps} client={participantsClient} />}
                {step === 'filing' && (
                  <FilingStep
                    {...stepProps}
                    folder={folder}
                    onFolderTaken={() => setFolder(null)}
                    processing={processing}
                    uploadsFailed={uploadsFailed}
                    filing={filing}
                    tray={tray}
                    arrival={arrival}
                  />
                )}
                {step === 'reading' && <ReadingStep {...stepProps} />}
                {step === 'questions' && <QuestionsStep {...stepProps} />}
                {done && (
                  <DoneStep view={view} projectName={projectName} starters={done.starters} onAsk={(question) => onAsk?.(question)} />
                )}
                {step === 'profile' && !done && <ProfileStep {...stepProps} onComplete={finish} onChangeBuilding={onChangeBuilding} />}
              </div>
            </main>

            {done && <DoneFooter view={view} onAnswer={() => setJustFinished(null)} onLeave={leave} />}
            {!profileOnly && (
              <SetupFooter
                step={step}
                progress={footer.progress}
                ownsPrimary={footer.ownsPrimary}
                slotRef={footer.slotRef}
                onNext={stepProps.onNext}
              />
            )}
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
