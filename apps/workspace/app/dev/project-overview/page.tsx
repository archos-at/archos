'use client'

import type { JSX } from 'react'
import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect } from 'react'
import { openProjectOverview } from '@/components/shell/project-overview-entry'
import { ProjectOverviewWindow } from '@/components/shell/project-overview-window'
import { I18nProvider } from '@/i18n'
import type { Project } from '@/lib/db/schema/projects'
import { toOverviewProject } from '@/lib/projects/overview-project'
import { makeProject, minutesAgo, PROJECTS } from '../_fixtures/overview-projects'

const VIEWER_ACTIVITY: Record<string, string> = {
  p1: minutesAgo(12).toISOString(),
  p2: minutesAgo(60 * 3).toISOString(),
  p3: minutesAgo(60 * 27).toISOString(),
}

const WITH_LIFECYCLE: Project[] = PROJECTS.map((project) => {
  if (project.id === 'p4') return { ...project, status: 'paused', pausedAt: minutesAgo(60 * 24 * 30) }
  if (project.id === 'p6' || project.id === 'p8' || project.id === 'p9') {
    return {
      ...project,
      status: 'closed',
      closedAt: minutesAgo(60 * 24 * 60),
      closedBy: 'user_me',
      closedOutcome: project.id === 'p6' ? 'cancelled' : 'completed',
      endedOn: '2026-08-01',
    }
  }
  return project
})

// ?variant=many: an office with a long tail of projects, so the window scrolls and fades its last rows.
const MANY: Project[] = [
  ...WITH_LIFECYCLE,
  ...Array.from({ length: 12 }, (_, index) =>
    makeProject(`s${index}`, `Scorecard Wohnbau ${String.fromCharCode(65 + index)}`, 'Wohnbau · Wien', 60 * 24 * (45 + index * 6), `Teststraße ${index + 1}, 1100 Wien`)
  ),
]

function ProjectOverviewPreview(): JSX.Element {
  const variant = useSearchParams()?.get('variant')
  useEffect(() => openProjectOverview({ summon: 'keyboard' }), [])
  return (
    <div data-testid="project-overview-preview" className="bg-background text-foreground min-h-dvh">
      <ProjectOverviewWindow
        projects={(variant === 'empty' ? [] : variant === 'many' ? MANY : WITH_LIFECYCLE).map(toOverviewProject)}
        viewerActivity={variant === 'fresh' ? {} : VIEWER_ACTIVITY}
      />
    </div>
  )
}

export default function ProjectOverviewDevPage(): JSX.Element {
  return (
    <I18nProvider initialLocale="de">
      <Suspense>
        <ProjectOverviewPreview />
      </Suspense>
    </I18nProvider>
  )
}
