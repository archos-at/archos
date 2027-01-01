'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ChevronRight, ClipboardList } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { Progress } from '@/components/ui/progress'
import { useTranslations } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import { cn } from '@/lib/utils'
import { SETUP_RESUME, setupHref } from './setup-address'
import { useShownSetup, type ShownSetup } from './setup-progress'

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

/** One quiet line under the greeting. How far the setup is stands in the setup itself. */
export function SetupResumeLine({ projectId }: { projectId: string | null | undefined }): JSX.Element | null {
  const shown = useShownSetup(projectId)
  return shown && <ResumeLine shown={shown} />
}

function ResumeLine({ shown }: { shown: ShownSetup }): JSX.Element {
  const tShell = useTranslations(intakeShellCopy)
  const href = useResumeHref(shown)
  const start = shown.progress?.start
  return (
    <Link
      href={href}
      scroll={false}
      data-testid="setup-resume-line"
      data-attr="setup-resume-continue"
      className={cn(
        'text-muted-foreground hover:text-foreground rounded-inline touch-target mt-2 flex items-center gap-1 text-sm',
        FOCUS_RING,
        'md:[body:has([data-slot=sidebar][data-state=expanded]_[data-slot=setup-rail-entry])_&]:hidden'
      )}
    >
      {start ? tShell(`resume.${start}`) : tShell('entry.ariaResume')}
      <ChevronRight className="size-3.5 shrink-0" aria-hidden />
    </Link>
  )
}
