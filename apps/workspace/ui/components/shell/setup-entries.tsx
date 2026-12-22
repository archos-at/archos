'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ArrowRight, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Spinner } from '@/components/ui/spinner'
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

const isWorking = (progress: SetupProgress | null): boolean =>
  progress?.activity === 'uploading' || progress?.activity === 'analyzing'

function railPosition(progress: SetupProgress, tShell: Translator): string | null {
  const { activity, documents, openQuestions } = progress
  if (activity === 'analyzing') return documents ? tShell('entry.position', { current: documents.read, total: documents.total }) : null
  if (activity === 'ready') return openQuestions > 0 ? tShell('notes.open', { count: openQuestions }) : null
  if (activity) return null
  return tShell('entry.position', { current: progress.position, total: progress.total })
}

function railShare(progress: SetupProgress): number {
  const { activity, documents } = progress
  if (activity === 'ready') return 100
  const { read, total } = activity === 'analyzing' && documents ? documents : { read: progress.position, total: progress.total }
  return Math.round((read / total) * 100)
}

export function SetupRailEntry({ projectId }: { projectId: string | null }): JSX.Element | null {
  const shown = useShownSetup(projectId)
  if (shown === null) return null
  return <RailEntry shown={shown} />
}

function RailEntry({ shown }: { shown: ShownSetup }): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const href = useResumeHref(shown)
  const { progress } = shown
  const activity = progress?.activity ?? null
  const position = progress && railPosition(progress, tShell)
  const label = activity ? tShell(`activity.${activity}`) : tShell('entry.label')
  return (
    <Link
      href={href}
      scroll={false}
      data-slot="setup-rail-entry"
      data-testid="setup-rail-entry"
      data-activity={activity ?? undefined}
      aria-label={
        activity
          ? tShell('entry.ariaActivity', { status: position ? `${label}, ${position}` : label })
          : progress
            ? tShell('entry.aria', {
                current: progress.position,
                total: progress.total,
                step: tShell(`steps.${progress.step}`),
              })
            : tShell('entry.ariaResume')
      }
      className={cn(
        'hover:bg-hover touch-target mt-3 flex shrink-0 flex-col justify-center gap-1.5 rounded-control px-3 py-2 text-[13px]',
        'transition-colors duration-quick ease-out motion-reduce:transition-none'
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-foreground flex min-w-0 items-center gap-2 font-medium">
          {isWorking(progress) ? (
            <Spinner size="xs" className="text-muted-foreground shrink-0" aria-hidden />
          ) : (
            <Sparkles className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          )}
          <span className="truncate">{label}</span>
        </span>
        {position && <span className="text-muted-foreground shrink-0 tabular-nums">{position}</span>}
      </span>
      <Progress
        value={progress ? railShare(progress) : 0}
        aria-hidden
        className="bg-border h-0.5"
      />
    </Link>
  )
}

export function setupResumeDetails(progress: SetupProgress, tShell: Translator): string[] {
  const details = [tShell('resume.position', { current: progress.position, total: progress.total })]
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
          {progress?.activity
            ? tShell(`activity.${progress.activity}`)
            : progress
              ? tShell('resume.paused', { step: tShell(`steps.${progress.step}`) }) : tShell('resume.open')}
        </p>
        <p className="text-muted-foreground text-pretty text-[13px]">
          {progress ? setupResumeDetails(progress, tShell).join(' · ') : tShell('resume.openNote')}
        </p>
      </div>
      <Button asChild size="sm" variant="secondary" className="shrink-0" data-attr="setup-resume-continue">
        <Link href={href} scroll={false}>
          {tShell('resume.continue')}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </div>
  )
}
