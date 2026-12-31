'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ArrowRight, ClipboardList } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useTranslations, type Translator } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import { cn } from '@/lib/utils'
import { SETUP_RESUME, setupHref } from './setup-address'
import { useShownSetup, type SetupProgress, type ShownSetup } from './setup-progress'

function useResumeHref({ projectId, progress }: ShownSetup): string {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  return setupHref(projectId, pathname, searchParams?.toString() ?? null, progress?.step ?? SETUP_RESUME)
}

export function SetupRailEntry({ projectId }: { projectId: string | null }): JSX.Element | null {
  const shown = useShownSetup(projectId)
  return (
    <Arrival key={projectId} className="shrink-0">
      {shown && <RailEntry shown={shown} />}
    </Arrival>
  )
}

function RailEntry({ shown }: { shown: ShownSetup }): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const href = useResumeHref(shown)
  const progress = shown.progress?.start ? null : shown.progress
  return (
    <Link
      href={href}
      scroll={false}
      data-slot="setup-rail-entry"
      data-testid="setup-rail-entry"
      data-rail-wide=""
      aria-label={
        progress
          ? tShell('entry.aria', {
              current: progress.position,
              total: progress.total,
              step: tShell(`steps.${progress.step}`),
            })
          : tShell('entry.ariaResume')
      }
      className={cn(
        'hover:bg-selected active:bg-pressed touch-target mt-3 flex shrink-0 flex-col justify-center gap-1.5 rounded-control px-3 py-2 text-[13px]',
        'transition-colors duration-quick ease-out hover:duration-0 motion-reduce:transition-none'
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-foreground flex min-w-0 items-center gap-[11px] font-medium">
          <ClipboardList className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span className="truncate">{tShell('entry.label')}</span>
        </span>
        {progress && (
          <span className="text-muted-foreground shrink-0 tabular-nums">
            {tShell('entry.position', { current: progress.position, total: progress.total })}
          </span>
        )}
      </span>
      <Progress
        value={progress ? Math.round((progress.position / progress.total) * 100) : 0}
        aria-hidden
        className="bg-border h-0.5"
      />
    </Link>
  )
}

export function setupResumeDetails(progress: SetupProgress, tShell: Translator): string[] {
  const details = progress.start
    ? [tShell('resume.startNote')]
    : [tShell('resume.position', { current: progress.position, total: progress.total })]
  if (progress.openQuestions > 0) details.push(tShell('resume.questions', { count: progress.openQuestions }))
  if (progress.documents && progress.documents.read < progress.documents.total) {
    details.push(tShell('resume.documents', { read: progress.documents.read, total: progress.documents.total }))
  }
  return details
}

export function SetupResumeCard({ projectId }: { projectId: string | null | undefined }): JSX.Element | null {
  const shown = useShownSetup(projectId)
  if (shown === null) return null
  return <ResumeCard shown={shown} />
}

function ResumeCard({ shown }: { shown: ShownSetup }): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const href = useResumeHref(shown)
  const { progress } = shown
  return (
    <div
      data-testid="setup-resume-card"
      className={cn(
        'bg-card mt-6 flex w-full max-w-md items-center gap-3 rounded-surface px-4 py-3 shadow-xs',
        'md:[body:has([data-slot=sidebar][data-state=expanded]_[data-slot=setup-rail-entry])_&]:hidden'
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="text-foreground truncate text-sm font-medium">
          {progress?.start ? tShell(`resume.${progress.start}`) : progress ? tShell('resume.paused', { step: tShell(`steps.${progress.step}`) }) : tShell('resume.open')}
        </p>
        <p className="text-muted-foreground text-pretty text-[13px]">
          {progress ? setupResumeDetails(progress, tShell).join(' · ') : tShell('resume.openNote')}
        </p>
      </div>
      <Button asChild size="sm" variant="secondary" className="shrink-0" data-attr="setup-resume-continue">
        <Link href={href} scroll={false}>
          {tShell(progress?.start ? 'resume.start' : 'resume.continue')}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </div>
  )
}
