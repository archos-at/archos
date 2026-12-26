'use client'

// The setup an office keeps while project-setup-window is off for it; all of sheet/ goes with it. Drop after release 2027-W13.
import type { JSX, ReactNode } from 'react'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { LoadError } from '@/components/ui/load-error'
import { PageSheet } from '@/components/ui/page-sheet'
import { useTranslations } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import { RequestError } from '@/lib/api/json-client'
import { createProjectIntakeClient, type ProjectIntakeClient } from '@/lib/project-intake/client'
import type { IntakeView } from '@/lib/project-intake/types'
import { useAskProject } from '../../hooks/use-ask-project'
import { useIntake } from '../../hooks/use-intake'
import { SETUP_DROP_PARAM, SETUP_PARAM, withoutSetup } from '@/components/shell/setup-address'
import { useSetupProgressStore } from '@/components/shell/setup-progress'
import { setupProgressOf } from '../lib/setup-sheet'
import { startsWithAQuestion } from '../lib/start'
import { IntakeSetupSession, NoIntakeSetup } from './intake-setup'
import { resumeSetupStep } from './intake-setup-view'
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
      if (error instanceof RequestError && error.status === 404) setLoaded({ kind: 'none' })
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
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  return (
    <PageSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title={title}
      closeLabel={tShell('head.later')}
      headerless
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
}): JSX.Element {
  const intake = useIntake({ projectId, initial, client: api })
  const { view, refresh } = intake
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

  useEffect(() => {
    if (!open || isSetupStepId(asked)) return
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    params.set(SETUP_PARAM, step)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }, [asked, open, pathname, router, searchParams, step])

  const wasOpen = useRef(open)
  useEffect(() => {
    if (open && !wasOpen.current) void refresh()
    wasOpen.current = open
  }, [open, refresh])

  const { complete } = intake
  const leave = useCallback(() => {
    onClose()
    if (view.status === 'ready' && view.canComplete && startsWithAQuestion(view)) void complete()
  }, [complete, onClose, view])

  const askProject = useAskProject(projectId, open)
  const ask = (question: string): void => {
    leave()
    askProject(question)
  }

  const progress = useMemo(() => setupProgressOf(view, step), [view, step])
  const publish = useSetupProgressStore((state) => state.publish)
  useEffect(() => {
    publish(projectId, progress)
  }, [progress, projectId, publish])

  return (
    <SetupSheetFrame open={open} title={title} onClose={leave}>
      <IntakeSetupSession
        intake={intake}
        projectId={projectId}
        projectName={projectName}
        collectionName={collectionName}
        projectClosed={projectClosed}
        dropKey={dropKey}
        onStepShown={onStepShown}
        heldStep={step}
        onLeave={leave}
        onAsk={ask}
      />
    </SetupSheetFrame>
  )
}
