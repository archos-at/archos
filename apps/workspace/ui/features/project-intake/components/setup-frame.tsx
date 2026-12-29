'use client'

import type { JSX, ReactNode } from 'react'
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { ArrowRight, Check, ChevronDown, ChevronLeft, Clock, X } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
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

export function StepFooter({ primary, aside, note, progress }: StepFooterContent): JSX.Element | null {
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
      {note && slots.note && createPortal(note, slots.note)}
    </>
  )
}

interface BarProps {
  projectId: string
  projectName?: string
  /** Null once the setup is over: every step is done and none is the current one. */
  step: SetupStepId | null
  summaries: readonly SetupStepSummary[]
  progress?: StepProgress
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

export function SetupClose({ projectId, onLeave, headless }: { projectId: string; onLeave?: () => void; headless: boolean }): JSX.Element {
  return (
    <LeaveControl
      projectId={projectId}
      onLeave={onLeave}
      className={cn(
        'text-muted-foreground hover:bg-hover hover:text-foreground focus-visible:ring-ring/60 absolute right-4 top-4 z-10 size-9 items-center justify-center rounded-control focus-visible:ring-2 pointer-coarse:size-11',
        headless ? 'flex' : 'hidden lg:flex',
      )}
    >
      <X className="size-4" aria-hidden />
    </LeaveControl>
  )
}

/** The steps beside the work, from the width that carries both; below it `SetupHeader` names the step. */
export function SetupRail({
  projectId,
  projectName,
  address,
  step,
  summaries,
  onGoTo,
  onLeave,
}: Omit<BarProps, 'progress'> & { address?: string | null }): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  return (
    <aside className="border-border bg-card hidden w-[232px] shrink-0 flex-col border-r px-5 pb-4 pt-8 lg:flex" data-testid="intake-setup-rail">
      <SectionLabel as="p">{tShell('head.eyebrow')}</SectionLabel>
      {projectName && <p className="mt-2 line-clamp-2 text-[15px] font-medium [overflow-wrap:anywhere]">{projectName}</p>}
      {address && <p className="text-muted-foreground mt-0.5 text-[13px]">{address}</p>}
      <StepRail step={step} summaries={summaries} onGoTo={onGoTo} />
      {step && (
        <div className="mt-auto pt-6">
          <p className="text-muted-foreground mb-3 text-[13px] leading-snug">{tShell('head.laterNote')}</p>
          <LeaveControl
            projectId={projectId}
            onLeave={onLeave}
            className="border-border hover:bg-hover focus-visible:ring-ring/60 flex h-10 w-full items-center justify-center gap-2 rounded-control border text-sm font-medium focus-visible:ring-2"
          >
            <Clock className="size-4" aria-hidden />
            {tShell('head.later')}
          </LeaveControl>
        </div>
      )}
    </aside>
  )
}

export function SetupHeader({
  projectId,
  step,
  summaries,
  progress,
  onGoTo,
  onLeave,
}: Omit<BarProps, 'projectName' | 'step'> & { step: SetupStepId }): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const index = SETUP_STEP_IDS.indexOf(step)
  const total = SETUP_STEP_IDS.length
  return (
    <header className="bg-background/95 border-border shrink-0 border-b lg:hidden" data-testid="intake-setup-head">
      <div className="relative px-4 pb-3 pt-3">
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
              <SectionLabel className="tabular-nums">
                {tShell('steps.progress', { current: index + 1, total })}
              </SectionLabel>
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
            {progress && `${progress.done}/${progress.total}`}
          </span>
        </div>
        {progress && <ProgressLine progress={progress} className="absolute inset-x-4 bottom-1 w-auto" />}
      </div>
    </header>
  )
}

function StepRail({
  step,
  summaries,
  onGoTo,
}: {
  step: SetupStepId | null
  summaries: readonly SetupStepSummary[]
  onGoTo: (step: SetupStepId) => void
}): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const over = step === null
  const current = over ? SETUP_STEP_IDS.length : SETUP_STEP_IDS.indexOf(step)
  return (
    <nav aria-label={tShell('steps.label')} className="mt-12">
      <ol>
        {summaries.map((summary, i) => {
          const active = i === current
          const done = over || (i < current && !summary.open)
          const label = tShell(`steps.${summary.id}`)
          const last = i === summaries.length - 1
          return (
            <li key={summary.id} className={cn('relative', !last && 'min-h-[70px]')}>
              {!last && (
                <span
                  aria-hidden
                  className={cn('duration-base absolute bottom-1.5 left-[13.5px] top-[34px] w-px transition-colors ease-out', i < current ? 'bg-primary' : 'bg-border')}
                />
              )}
              <button data-attr="intake-go-to"
                type="button"
                onClick={() => onGoTo(summary.id)}
                disabled={over}
                aria-current={active ? 'step' : undefined}
                aria-label={summary.note ? `${i + 1}. ${label} — ${summary.note}` : `${i + 1}. ${label}`}
                className={cn(
                  'focus-visible:ring-ring/60 flex w-full items-start gap-3.5 rounded-md text-left text-[15px] focus-visible:ring-2',
                  active ? 'text-foreground font-medium' : done ? 'text-foreground' : 'text-muted-foreground',
                  !over && 'hover:text-foreground',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'duration-base flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold tabular-nums transition-colors ease-out',
                    active && 'border-primary bg-primary text-primary-foreground',
                    done && 'border-primary text-foreground',
                    !active && !done && 'border-border text-muted-foreground',
                  )}
                >
                  <GlyphSwap name={done ? 'done' : 'open'}>{done ? <Check className="size-3.5" strokeWidth={2.5} /> : i + 1}</GlyphSwap>
                </span>
                <span className="min-w-0 pt-[3px]">
                  <span className="block truncate leading-[22px]">{label}</span>
                  {summary.note && (
                    <span className={cn('block truncate text-[13px] font-normal', summary.open && !over ? 'text-warning' : 'text-muted-foreground')}>
                      <span className="block truncate">{summary.note}</span>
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
      className="bg-background/95 border-border shrink-0 border-t px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 md:flex md:h-[72px] md:items-center md:justify-between md:gap-6 md:px-9 md:py-0"
      data-testid="intake-setup-footer"
    >
      <div className="hidden min-w-0 items-center gap-4 md:flex">
        <span ref={slotRef('note')} className="text-muted-foreground min-w-0 text-[13px] empty:hidden" />
        {progress && (
          <>
            <ProgressLine progress={progress} className="w-[120px] shrink-0" />
            <span className="text-muted-foreground shrink-0 text-[13px] tabular-nums">{progress.label}</span>
          </>
        )}
        <span ref={slotRef('asideDesk')} className="shrink-0 empty:hidden" />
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

export const PRIMARY_ACTION_CLASS =
  'h-[50px] w-full rounded-xl text-base md:h-[42px] md:w-auto md:rounded-[7px] md:px-5 md:text-sm'

export const ASIDE_ACTION_CLASS =
  'text-muted-foreground hover:text-foreground touch-target text-[15px] underline-offset-4 hover:underline md:text-[13px] md:underline'
