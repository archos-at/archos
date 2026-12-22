'use client'

import type { JSX, ReactNode } from 'react'
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { ArrowRight, Check, ChevronDown, ChevronLeft, Clock } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import { Button, buttonVariants } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { SectionLabel } from '@/components/ui/section-label'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import { cn } from '@/lib/utils'
import { SETUP_STEP_IDS, type SetupStepId, type SetupStepSummary } from './steps/types'

export interface StepProgress {
  done: number
  total: number
  label: string
}

export interface StepFooterContent {
  primary?: ReactNode
  aside?: ReactNode
  note?: ReactNode
  attention?: boolean
  progress?: StepProgress
}

type SlotName = 'primary' | 'asideDesk' | 'asidePhone' | 'note'

interface FooterChannel {
  slots: Partial<Record<SlotName, HTMLElement>>
  setProgress: (progress: StepProgress | null) => void
  setOwnsPrimary: (owns: boolean) => void
}

const FooterContext = createContext<FooterChannel | null>(null)

export function useStepFooterChannel(): {
  channel: FooterChannel
  progress: StepProgress | null
  ownsPrimary: boolean
  slotRef: (name: SlotName) => (element: HTMLElement | null) => void
} {
  const [slots, setSlots] = useState<Partial<Record<SlotName, HTMLElement>>>({})
  const [progress, setProgress] = useState<StepProgress | null>(null)
  const [ownsPrimary, setOwnsPrimary] = useState(false)
  const channel = useMemo(() => ({ slots, setProgress, setOwnsPrimary }), [slots])
  const refs = useMemo(() => {
    const attach = (name: SlotName) => (element: HTMLElement | null) =>
      setSlots((current) =>
        current[name] === (element ?? undefined) ? current : { ...current, [name]: element ?? undefined }
      )
    return { primary: attach('primary'), asideDesk: attach('asideDesk'), asidePhone: attach('asidePhone'), note: attach('note') }
  }, [])
  const slotRef = useCallback((name: SlotName) => refs[name], [refs])
  return { channel, progress, ownsPrimary, slotRef }
}

export const StepFooterProvider = FooterContext.Provider

export function StepFooter({ primary, aside, note, attention = false, progress }: StepFooterContent): JSX.Element | null {
  const channel = useContext(FooterContext)
  const setProgress = channel?.setProgress
  const setOwnsPrimary = channel?.setOwnsPrimary
  const hasProgress = progress !== undefined
  const done = progress?.done ?? 0
  const total = progress?.total ?? 0
  const label = progress?.label ?? ''
  const ownsPrimary = primary !== undefined && primary !== null
  useLayoutEffect(() => {
    setProgress?.(hasProgress ? { done, total, label } : null)
    return () => setProgress?.(null)
  }, [setProgress, hasProgress, done, total, label])
  useLayoutEffect(() => {
    setOwnsPrimary?.(ownsPrimary)
    return () => setOwnsPrimary?.(false)
  }, [setOwnsPrimary, ownsPrimary])
  if (!channel) return null
  const { slots } = channel
  return (
    <>
      {ownsPrimary && slots.primary && createPortal(primary, slots.primary)}
      {aside && slots.asideDesk && createPortal(aside, slots.asideDesk)}
      {aside && slots.asidePhone && createPortal(aside, slots.asidePhone)}
      {note && slots.note && createPortal(
        <>
          {attention && <NoteDot />}
          <span className="min-w-0">{note}</span>
        </>,
        slots.note
      )}
    </>
  )
}

interface BarProps {
  projectId: string
  projectName?: string
  address?: string | null
  step: SetupStepId
  summaries: readonly SetupStepSummary[]
  progress?: StepProgress
  finished?: boolean
  onGoTo: (step: SetupStepId) => void
  onLeave?: () => void
}

function overviewHref(projectId: string): string {
  return `/app/projects/${encodeURIComponent(projectId)}/settings`
}

function LeaveControl({
  projectId,
  onLeave,
  className,
  children,
}: {
  projectId: string
  onLeave?: () => void
  className: string
  children: ReactNode
}): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  if (onLeave) {
    return (
      <button type="button" onClick={onLeave} aria-label={tShell('head.laterAria')} className={className} data-attr="intake-later">
        {children}
      </button>
    )
  }
  return (
    <Link href={overviewHref(projectId)} aria-label={tShell('head.laterAria')} className={className}>
      {children}
    </Link>
  )
}

export function SetupBar({ projectId, projectName, address, step, summaries, progress, finished = false, onGoTo, onLeave }: BarProps): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const index = SETUP_STEP_IDS.indexOf(step)
  const total = SETUP_STEP_IDS.length
  return (
    <>
      <aside
        className="bg-desk border-border hidden w-60 shrink-0 flex-col overflow-y-auto border-r px-6 py-7 md:flex lg:w-[272px]"
        data-testid="intake-setup-rail"
      >
        <Logo kind="wordmark" size="small" />
        <SectionLabel as="p" className="mt-8">
          {tShell('head.eyebrow')}
        </SectionLabel>
        {projectName && <p className="mt-1.5 text-lg font-medium leading-snug [overflow-wrap:anywhere]">{projectName}</p>}
        {address && <p className="text-muted-foreground text-[13px]">{address}</p>}
        <StepRail step={step} summaries={summaries} finished={finished} onGoTo={onGoTo} />
        {!finished && (
          <div className="mt-auto pt-8">
            <p className="text-muted-foreground text-pretty text-[13px]">{tShell('head.laterHint')}</p>
            <LeaveControl
              projectId={projectId}
              onLeave={onLeave}
              className={cn(buttonVariants({ variant: 'secondary' }), 'mt-2.5 h-10 w-full')}
            >
              <Clock aria-hidden />
              {tShell('head.later')}
            </LeaveControl>
          </div>
        )}
      </aside>

      <header className="bg-background/95 border-border shrink-0 border-b md:hidden" data-testid="intake-setup-head">
      <div className="px-4 pb-3 pt-3">
        <div className="flex items-center justify-between">
          <LeaveControl projectId={projectId} onLeave={onLeave} className="-ml-2 flex size-11 items-center justify-center">
            <ChevronLeft className="size-5" aria-hidden />
          </LeaveControl>
          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex touch-target flex-col items-center justify-center rounded-md px-2"
              aria-label={tShell('head.stepMenu', {
                current: index + 1,
                total,
                step: tShell(`steps.${step}`),
              })}
            >
              <SectionLabel>{tShell('steps.progress', { current: index + 1, total })}</SectionLabel>
              <span className="flex items-center gap-1 text-[15px] font-medium">
                {tShell(`steps.${step}`)}
                <ChevronDown className="text-muted-foreground size-3.5" aria-hidden />
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-56">
              {summaries.map((summary, i) => (
                <DropdownMenuItem
                  key={summary.id}
                  onSelect={() => onGoTo(summary.id)}
                  aria-current={summary.id === step ? 'step' : undefined}
                  className="touch-target"
                >
                  <span className="text-muted-foreground w-4 tabular-nums">{i + 1}</span>
                  <span className={cn('flex-1', summary.id === step && 'font-medium')}>
                    {tShell(`steps.${summary.id}`)}
                  </span>
                  {summary.note && <span className="text-muted-foreground text-xs">{summary.note}</span>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="text-muted-foreground w-11 text-right text-[13px] tabular-nums">
            {progress ? `${progress.done}/${progress.total}` : ''}
          </span>
        </div>
        {progress && <ProgressLine progress={progress} className="mt-2.5" />}
      </div>
      </header>
    </>
  )
}

function StepRail({
  step,
  summaries,
  finished,
  onGoTo,
}: {
  step: SetupStepId
  summaries: readonly SetupStepSummary[]
  finished: boolean
  onGoTo: (step: SetupStepId) => void
}): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const current = SETUP_STEP_IDS.indexOf(step)
  return (
    <nav aria-label={tShell('steps.label')} className="mt-10">
      <ol className="flex flex-col">
        {summaries.map((summary, i) => {
          const active = i === current && !finished
          const done = (finished || i < current) && !summary.open
          const label = tShell(`steps.${summary.id}`)
          const waits = summary.id === 'questions' && summary.open
          return (
            <li key={summary.id} className="relative flex min-h-[70px] last:min-h-0">
              {i < summaries.length - 1 && (
                <span aria-hidden className={cn('absolute bottom-1.5 left-3.5 top-[34px] w-px', done ? 'bg-foreground' : 'bg-foreground/20')} />
              )}
              <button
                type="button"
                data-attr="intake-go-to"
                onClick={() => onGoTo(summary.id)}
                aria-current={i === current ? 'step' : undefined}
                aria-label={summary.note ? `${i + 1}. ${label} — ${summary.note}` : `${i + 1}. ${label}`}
                className={cn(
                  'focus-visible:ring-ring/60 hover:text-foreground flex w-full items-start gap-3.5 self-start rounded-control text-left text-[15px] leading-7 focus-visible:ring-2',
                  active ? 'text-foreground font-medium' : done ? 'text-foreground' : 'text-muted-foreground'
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-medium tabular-nums',
                    active ? 'border-primary bg-primary text-primary-foreground' : done ? 'border-foreground' : 'border-strong'
                  )}
                >
                  {done && !active ? <Check className="size-3.5" strokeWidth={2.5} /> : i + 1}
                </span>
                <span className="min-w-0">
                  {label}
                  {summary.note && (
                    <span
                      className={cn(
                        '-mt-1 flex items-center gap-1.5 text-[13px] font-normal leading-5',
                        waits ? 'text-warning' : 'text-muted-foreground'
                      )}
                    >
                      {waits && <NoteDot />}
                      {summary.note}
                    </span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export function NoteDot(): JSX.Element {
  return <span aria-hidden className="bg-warning size-1.5 shrink-0 rounded-full" />
}

export function StepHeading({ title, children, aside }: { title: ReactNode; children?: ReactNode; aside?: ReactNode }): JSX.Element {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-balance text-2xl font-medium leading-tight md:text-[28px]">{title}</h1>
        {children && <div className="text-muted-foreground mt-2 text-pretty text-[15px]">{children}</div>}
      </div>
      {aside}
    </div>
  )
}

function ProgressLine({ progress, className }: { progress: StepProgress; className?: string }): JSX.Element {
  const share = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0
  return <Progress value={share} aria-label={progress.label} className={cn('bg-border h-1', className)} />
}

export function SetupFooter({
  step,
  progress,
  ownsPrimary,
  slotRef,
  onNext,
}: {
  step: SetupStepId
  progress: StepProgress | null
  ownsPrimary: boolean
  slotRef: (name: SlotName) => (element: HTMLElement | null) => void
  onNext?: () => void
}): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const index = SETUP_STEP_IDS.indexOf(step)
  const next = SETUP_STEP_IDS[index + 1]
  return (
    <footer
      className="bg-background/95 border-border shrink-0 border-t px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 md:flex md:min-h-[72px] md:items-center md:justify-between md:gap-6 md:px-8 md:py-3 lg:px-14"
      data-testid="intake-setup-footer"
    >
      <div className="hidden min-w-0 items-center gap-4 md:flex">
        <span ref={slotRef('asideDesk')} className="shrink-0 empty:hidden" />
        <span ref={slotRef('note')} className="text-muted-foreground flex min-w-0 items-center gap-2.5 text-[13px] empty:hidden" />
        {progress && (
          <>
            <ProgressLine progress={progress} className="w-[120px] shrink-0" />
            <span className="text-muted-foreground shrink-0 text-[13px] tabular-nums">{progress.label}</span>
          </>
        )}
      </div>
      <div className="flex flex-col gap-1.5 md:shrink-0 md:flex-row md:items-center">
        <div ref={slotRef('primary')} className="contents [&>*]:w-full md:[&>*]:w-auto" />
        {!ownsPrimary && next && onNext && (
          <Button type="button" onClick={onNext} className={PRIMARY_ACTION_CLASS} data-attr="intake-next">
            {tShell('footer.next', { step: tShell(`steps.${next}`) })}
            <ArrowRight aria-hidden />
          </Button>
        )}
        <div ref={slotRef('asidePhone')} className="flex justify-center empty:hidden md:hidden" />
      </div>
    </footer>
  )
}

export const SETUP_MAIN_CLASS = 'min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-6 md:px-8 md:pt-10 lg:px-14'

export const PRIMARY_ACTION_CLASS =
  'h-11 px-[18px] text-[15px] max-md:h-[50px] max-md:w-full max-md:text-base'

export const ASIDE_ACTION_CLASS =
  'text-muted-foreground hover:text-foreground touch-target text-[15px] underline-offset-4 hover:underline md:text-[13px] md:underline'
