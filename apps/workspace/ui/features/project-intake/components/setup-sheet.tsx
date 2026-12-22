'use client'

import type { JSX, ReactNode } from 'react'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { LoadError } from '@/components/ui/load-error'
import { PageSheet } from '@/components/ui/page-sheet'
import { useLocale, useTranslations } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import {
  createProjectIntakeClient,
  ProjectIntakeRequestError,
  type ProjectIntakeClient,
} from '@/lib/project-intake/client'
import type { IntakeView } from '@/lib/project-intake/types'
import { useIntake, type UseIntake } from '../hooks/use-intake'
import { useIntakeUpload } from '../hooks/use-intake-upload'
import { SETUP_DROP_PARAM, SETUP_PARAM, setupHref, withoutSetup } from '@/components/shell/setup-address'
import { useSetupProgressStore } from '@/components/shell/setup-progress'
import { useDocumentsStore } from '@/features/documents/store'
import { UploadOrchestrator } from '@/features/documents/orchestrator'
import { arrivedUploads } from '../lib/upload-groups'
import { withArrivedFiles } from '../lib/arrived-files'
import { questionRound } from '../lib/question-round'
import { documentsAwaitReading, setupProgressOf, setupWorkOf, stepAfterReading, type SetupWork } from '../lib/setup-sheet'
import { IntakeSetupSession, NoIntakeSetup } from './intake-setup'
import { IntakeUploadDialogs } from './intake-upload-dialogs'
import { resumeSetupStep } from './intake-setup-view'
import { readingDocuments } from './reading/reading-milestones'
import { showSetupToast } from './setup-toast'
import { isSetupStepId, type SetupStepId } from './steps/types'

export interface ProjectSetupSheetProps {
  projectId: string
  projectName: string
  collectionName: string
  projectClosed: boolean
  setupOpen: boolean
  client?: ProjectIntakeClient
}

type Loaded = { kind: 'idle' } | { kind: 'none' } | { kind: 'failed' } | { kind: 'ready'; view: IntakeView }

export function ProjectSetupSheet(props: ProjectSetupSheetProps): JSX.Element {
  return (
    <Suspense fallback={null}>
      <SetupSheetHost {...props} />
    </Suspense>
  )
}

function SetupSheetHost({
  projectId,
  projectName,
  collectionName,
  projectClosed,
  setupOpen,
  client,
}: ProjectSetupSheetProps): JSX.Element | null {
  const tShell = useTranslations(intakeShellCopy)
  const api = useMemo(() => client ?? createProjectIntakeClient(), [client])
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const searchParams = useSearchParams()
  const search = searchParams?.toString() ?? ''
  const asked = searchParams?.get(SETUP_PARAM) ?? null
  const drop = searchParams?.get(SETUP_DROP_PARAM) ?? null
  const open = asked !== null
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'idle' })
  const loading = useRef(false)

  const load = useCallback(async (): Promise<void> => {
    if (loading.current) return
    loading.current = true
    try {
      setLoaded({ kind: 'ready', view: await api.get(projectId) })
    } catch (error) {
      if (error instanceof ProjectIntakeRequestError && error.status === 404) setLoaded({ kind: 'none' })
      else {
        console.error('[project-intake] the setup could not be loaded:', error)
        setLoaded({ kind: 'failed' })
      }
    } finally {
      loading.current = false
    }
  }, [api, projectId])

  const settled = loaded.kind === 'none' || loaded.kind === 'failed'
  const wasOpen = useRef(false)
  useEffect(() => {
    const opened = open && !wasOpen.current
    wasOpen.current = open
    if (loaded.kind === 'idle' ? setupOpen || open : opened && settled) void load()
  }, [load, loaded.kind, open, settled, setupOpen])

  const publish = useSetupProgressStore((state) => state.publish)
  const nothingOpen = loaded.kind === 'none' || (loaded.kind === 'idle' && !setupOpen)
  useEffect(() => {
    if (nothingOpen) publish(projectId, null)
  }, [nothingOpen, projectId, publish])

  const close = useCallback(() => {
    router.replace(withoutSetup(pathname, search), { scroll: false })
  }, [pathname, router, search])

  const title = tShell('sheet.title', { project: projectName })

  if (loaded.kind === 'ready') {
    return (
      <SetupSession
        initial={loaded.view}
        api={api}
        projectId={projectId}
        projectName={projectName}
        collectionName={collectionName}
        projectClosed={projectClosed}
        open={open}
        asked={asked}
        dropKey={drop}
        title={title}
        onClose={close}
      />
    )
  }
  if (loaded.kind === 'idle') return null
  return (
    <SetupSheetFrame open={open} title={title} onClose={close}>
      {loaded.kind === 'none' ? (
        <NoIntakeSetup projectId={projectId} />
      ) : (
        <div className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8">
          <LoadError onRetry={load} />
        </div>
      )}
    </SetupSheetFrame>
  )
}

function SetupSheetFrame({
  open,
  title,
  onClose,
  onExitComplete,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  onExitComplete?: () => void
  children: ReactNode
}): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  return (
    <PageSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      onExitComplete={onExitComplete}
      title={title}
      closeLabel={tShell('head.later')}
      headerless
      full
      bodyClassName="flex flex-col"
    >
      {children}
    </PageSheet>
  )
}

function SetupSession({
  initial,
  api,
  projectId,
  projectName,
  collectionName,
  projectClosed,
  open,
  asked,
  dropKey,
  title,
  onClose,
}: {
  initial: IntakeView
  api: ProjectIntakeClient
  projectId: string
  projectName: string
  collectionName: string
  projectClosed: boolean
  open: boolean
  asked: string | null
  dropKey: string | null
  title: string
  onClose: () => void
}): JSX.Element | null {
  const intake = useIntake({ projectId, initial, client: api })
  const { refresh, watch, awaiting, awaitReading } = intake
  const trackedFiles = useDocumentsStore((state) => state.trackedFiles)
  const files = useMemo(() => trackedFiles.filter((file) => file.collectionName === collectionName), [trackedFiles, collectionName])
  const uploading = files.some((file) => file.status === 'uploading')
  const view = useMemo(() => withArrivedFiles(intake.view, files), [intake.view, files])
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const searchParams = useSearchParams()
  const [step, setStep] = useState<SetupStepId>(() => resumeSetupStep(initial))
  const saved = useRef<SetupStepId | null>(initial.setupStep ?? null)
  const canSave = view.canDecide

  const onStepShown = useCallback(
    (shown: SetupStepId) => {
      setStep(shown)
      if (!canSave || saved.current === shown) return
      saved.current = shown
      api.saveStep(projectId, shown).catch((error: unknown) => {
        saved.current = null
        console.warn('[project-intake] the setup step could not be kept:', error)
      })
    },
    [api, canSave, projectId]
  )

  const resumed = resumeSetupStep({ ...view, setupStep: step })
  useEffect(() => {
    if (!open || isSetupStepId(asked)) return
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    params.set(SETUP_PARAM, resumed)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }, [asked, open, pathname, resumed, router, searchParams])

  const wasOpen = useRef(open)
  useEffect(() => {
    if (open && !wasOpen.current) void refresh()
    wasOpen.current = open
  }, [open, refresh])

  const wasUploading = useRef(uploading)
  useEffect(() => {
    if (wasUploading.current && !uploading) watch()
    wasUploading.current = uploading
  }, [uploading, watch])
  const arrived = documentsAwaitReading(view)
  useEffect(() => {
    if (arrived) awaitReading()
  }, [arrived, awaitReading])

  const readingEnded = view.status === 'ready' || view.status === 'failed'
  useEffect(() => {
    if (readingEnded) UploadOrchestrator.askNow()
  }, [readingEnded])

  const work = setupWorkOf(view, { uploading, awaiting })
  const { reread } = intake
  const onReread = useMemo(() => (canSave ? () => void reread() : undefined), [canSave, reread])
  useReadingEndedToast({ view, work, open, projectId, projectName, reread: onReread })

  const progress = useMemo(() => {
    const next = setupProgressOf(view, step, work, arrivedUploads(files))
    return next && onReread ? { ...next, reread: onReread } : next
  }, [files, onReread, view, step, work])
  const publish = useSetupProgressStore((state) => state.publish)
  useEffect(() => {
    publish(projectId, progress)
  }, [progress, projectId, publish])

  const failedUploads = files.filter((file) => file.status === 'failed').length
  useFailedUploadsToast({ failed: failedUploads, uploading, open, projectId })

  const [hosted, setHosted] = useState(open)
  if (open && !hosted) setHosted(true)
  const onGone = useCallback(() => setHosted(false), [])
  if (!hosted) return null
  return (
    <HostedSetup
      intake={intake}
      projectId={projectId}
      projectName={projectName}
      collectionName={collectionName}
      projectClosed={projectClosed}
      dropKey={dropKey}
      open={open}
      title={title}
      step={step}
      onStepShown={onStepShown}
      onClose={onClose}
      onGone={onGone}
    />
  )
}

/** The sheet with its uploads, which outlive it: a closed setup still sends its files and asks about them. */
function HostedSetup({
  intake,
  projectId,
  projectName,
  collectionName,
  projectClosed,
  dropKey,
  open,
  title,
  step,
  onStepShown,
  onClose,
  onGone,
}: {
  intake: UseIntake
  projectId: string
  projectName: string
  collectionName: string
  projectClosed: boolean
  dropKey: string | null
  open: boolean
  title: string
  step: SetupStepId
  onStepShown: (step: SetupStepId) => void
  onClose: () => void
  onGone: () => void
}): JSX.Element {
  const { watch, refresh } = intake
  const uploads = useIntakeUpload({
    projectId,
    collectionName,
    dropKey: projectClosed ? null : dropKey,
    onSettled: () => {
      watch()
      void refresh()
    },
  })
  const [exited, setExited] = useState(false)
  if (open && exited) setExited(false)
  const { underway } = uploads.shelfUpload
  useEffect(() => {
    if (!open && exited && !underway) onGone()
  }, [exited, onGone, open, underway])
  return (
    <>
      <SetupSheetFrame open={open} title={title} onClose={onClose} onExitComplete={() => setExited(true)}>
        <IntakeSetupSession
          intake={intake}
          uploads={uploads}
          projectId={projectId}
          projectName={projectName}
          collectionName={collectionName}
          projectClosed={projectClosed}
          onStepShown={onStepShown}
          heldStep={step}
          onLeave={onClose}
        />
      </SetupSheetFrame>
      {!open && <IntakeUploadDialogs shelfUpload={uploads.shelfUpload} />}
    </>
  )
}

function useFailedUploadsToast({
  failed,
  uploading,
  open,
  projectId,
}: {
  failed: number
  uploading: boolean
  open: boolean
  projectId: string
}): void {
  const tShell = useTranslations(intakeShellCopy)
  const router = useRouter()
  const before = useRef(uploading)
  useEffect(() => {
    const ended = before.current && !uploading
    before.current = uploading
    if (!ended || open || failed === 0) return
    showSetupToast({
      id: `setup-uploads-${projectId}`,
      tone: 'warning',
      title: tShell('ended.uploadsFailed', { count: failed }),
      primary: {
        label: tShell('ended.open'),
        icon: 'next',
        onPress: () => router.push(setupHref(projectId, window.location.pathname, window.location.search, 'filing'), { scroll: false }),
      },
    })
  }, [failed, open, projectId, router, tShell, uploading])
}

function useReadingEndedToast({
  view,
  work,
  open,
  projectId,
  projectName,
  reread,
}: {
  view: IntakeView
  work: SetupWork | null
  open: boolean
  projectId: string
  projectName: string
  reread?: () => void
}): void {
  const tShell = useTranslations(intakeShellCopy)
  const { locale } = useLocale()
  const router = useRouter()
  const before = useRef(work)
  useEffect(() => {
    const ended = before.current === 'analyzing' && work === null
    before.current = work
    if (!ended || open || (view.status !== 'ready' && view.status !== 'failed')) return
    const id = `setup-reading-${projectId}`
    const goTo = (step: SetupStepId) => () =>
      router.push(setupHref(projectId, window.location.pathname, window.location.search, step), { scroll: false })
    if (view.status === 'failed') {
      const { read, total } = readingDocuments(view)
      const goOn = { label: tShell('ended.open'), onPress: goTo('reading') }
      showSetupToast({
        id,
        tone: 'warning',
        title: tShell('ended.failed', { project: projectName }),
        note:
          total === null
            ? tShell('ended.failedNote')
            : `${tShell('ended.failedNote')} ${tShell('ended.failedCount', { read: read.toLocaleString(locale), total: total.toLocaleString(locale) })}`,
        primary: reread ? { label: tShell('ended.reread'), icon: 'again', onPress: reread } : { ...goOn, icon: 'next' },
        secondary: reread ? goOn : undefined,
      })
      return
    }
    const step = stepAfterReading(view)
    const count = questionRound(view).openIds.length
    showSetupToast({
      id,
      tone: 'success',
      title: tShell('ended.ready', { project: projectName }),
      note: count > 0 ? tShell('ended.questions', { count }) : tShell('ended.noQuestions'),
      attention: count > 0,
      primary: { label: tShell(step === 'profile' ? 'ended.toProfile' : 'ended.open'), icon: 'next', onPress: goTo(step) },
    })
  }, [locale, open, projectId, projectName, reread, router, tShell, view, work])
}
