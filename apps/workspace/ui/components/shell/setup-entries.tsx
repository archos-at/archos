'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ArrowRight, Check, RefreshCw, TriangleAlert } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import { cn } from '@/lib/utils'
import { SETUP_RESUME, setupHref } from './setup-address'
import { useShownSetup, type SetupActivity, type SetupProgress, type ShownSetup } from './setup-progress'

function useResumeHref({ projectId, progress }: ShownSetup): string {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  return setupHref(projectId, pathname, searchParams?.toString() ?? null, progress?.step ?? SETUP_RESUME)
}

function countOf(progress: SetupProgress, locale: string, tShell: Translator): string | null {
  const { activity, documents } = progress
  if (!documents || (activity !== 'uploading' && activity !== 'analyzing' && activity !== 'failed')) return null
  const counts = { current: documents.read.toLocaleString(locale), total: documents.total.toLocaleString(locale) }
  return tShell(activity === 'failed' ? 'entry.evaluated' : 'entry.position', counts)
}

function questionsOf({ activity, step, openQuestions }: SetupProgress, tShell: Translator): string | null {
  if (openQuestions > 0 && (activity === 'ready' || (activity === null && step === 'questions'))) return tShell('resume.questions', { count: openQuestions })
  return activity === 'ready' ? tShell('entry.noQuestions') : null
}

export function SetupRailEntry({ projectId }: { projectId: string | null }): JSX.Element | null {
  const shown = useShownSetup(projectId)
  if (shown === null) return null
  return <RailEntry shown={shown} />
}

function StatusMark({ activity }: { activity: SetupActivity | null }): JSX.Element | null {
  if (activity === 'uploading' || activity === 'analyzing') return <Spinner size="sm" className="shrink-0" aria-hidden />
  if (activity === 'failed') return <TriangleAlert className="text-warning size-4 shrink-0" aria-hidden />
  if (activity === 'ready') {
    return (
      <span aria-hidden className="bg-success text-background flex size-4 shrink-0 items-center justify-center rounded-full">
        <Check className="size-2.5" strokeWidth={3.5} />
      </span>
    )
  }
  return null
}

function StepSegments({ position, total }: { position: number; total: number }): JSX.Element {
  return (
    <span aria-hidden className="mt-2.5 flex gap-1">
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          className={cn(
            'h-0.5 flex-1 rounded-full',
            index + 1 < position ? 'bg-foreground' : index + 1 === position ? 'bg-muted-foreground' : 'bg-foreground/15'
          )}
        />
      ))}
    </span>
  )
}

const ENTRY_ACTION = 'mt-3 h-8 w-full text-[13px] pointer-coarse:h-11'

function RailEntry({ shown }: { shown: ShownSetup }): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const { locale } = useLocale()
  const href = useResumeHref(shown)
  const { progress } = shown
  const activity = progress?.activity ?? null
  const working = activity === 'uploading' || activity === 'analyzing'
  const failed = activity === 'failed'
  const count = progress && countOf(progress, locale, tShell)
  const questions = progress && questionsOf(progress, tShell)
  const status = activity ? tShell(`activity.${activity}`) : progress ? tShell(`steps.${progress.step}`) : tShell('resume.open')
  const share = progress?.documents && progress.documents.total > 0 ? (progress.documents.read / progress.documents.total) * 100 : 0
  return (
    <div
      data-slot="setup-rail-entry"
      data-testid="setup-rail-entry"
      data-activity={activity ?? undefined}
      className="bg-card hover:bg-hover relative mt-3 shrink-0 rounded-surface px-3.5 py-3 text-[13px] shadow-xs transition-colors duration-quick ease-out motion-reduce:transition-none"
    >
      <Link
        href={href}
        scroll={false}
        className="focus-visible:ring-ring/60 absolute inset-0 rounded-surface focus-visible:ring-2"
        aria-label={
          activity
            ? tShell('entry.ariaActivity', { status: [status, count, questions].filter(Boolean).join(', ') })
            : progress
              ? tShell('entry.aria', { current: progress.position, total: progress.total, step: tShell(`steps.${progress.step}`) })
              : tShell('entry.ariaResume')
        }
      />
      <span className="flex items-center justify-between gap-2">
        <SectionLabel as="span">{tShell('entry.label')}</SectionLabel>
        {progress && (
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {tShell('resume.position', { current: progress.position, total: progress.total })}
          </span>
        )}
      </span>
      {progress && <StepSegments position={progress.position} total={progress.total} />}
      <span className="mt-3 flex items-center gap-2.5 font-medium">
        <StatusMark activity={activity} />
        <span className="min-w-0 truncate">{status}</span>
      </span>
      {count && (
        <span className={cn('mt-2 flex gap-2.5 pl-[26px]', failed ? 'flex-col gap-1.5' : 'items-center')}>
          <Progress
            value={share}
            aria-hidden
            tone={failed ? 'warning' : 'solid'}
            className={cn('bg-foreground/15 h-0.5 rounded-full', failed ? 'w-full' : 'flex-1')}
          />
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{count}</span>
        </span>
      )}
      {questions && (
        <span className={cn('mt-1.5 flex items-center gap-2', activity && 'pl-[26px]', progress.openQuestions > 0 ? 'text-warning' : 'text-muted-foreground')}>
          {progress.openQuestions > 0 && <span aria-hidden className="bg-warning size-1.5 shrink-0 rounded-full" />}
          {questions}
        </span>
      )}
      {failed && progress?.reread ? (
        <Button type="button" variant="secondary" className={cn(ENTRY_ACTION, 'relative')} onClick={progress.reread} data-attr="setup-rail-reread">
          <RefreshCw aria-hidden />
          {tShell('ended.reread')}
        </Button>
      ) : (
        !working && (
          <span aria-hidden className={cn(buttonVariants({ variant: 'secondary' }), ENTRY_ACTION, 'pointer-events-none')}>
            {activity === 'ready' && progress?.step === 'profile' ? tShell('ended.toProfile') : tShell('resume.continue')}
            <ArrowRight />
          </span>
        )
      )}
    </div>
  )
}

export function setupResumeDetails(progress: SetupProgress, tShell: Translator): string[] {
  const details = [tShell('resume.position', { current: progress.position, total: progress.total })]
  if (progress.openQuestions > 0) details.push(tShell('resume.questions', { count: progress.openQuestions }))
  if (progress.documents && progress.documents.read < progress.documents.total) {
    const { read, total } = progress.documents
    details.push(progress.activity === 'uploading' ? tShell('notes.arrivedOf', { arrived: read, total }) : tShell('resume.documents', { read, total }))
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
