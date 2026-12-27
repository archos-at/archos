'use client'

import type { JSX } from 'react'
import { use } from 'react'
import { notFound } from 'next/navigation'
import { I18nProvider } from '@/i18n'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { RecommendedPanel } from '@/features/automation/components/recommended-panel'
import { TasksPanel } from '@/features/tasks/components/tasks-panel'
import { AutomationPreviewLinks } from '../../_fixtures/automation-links'
import { AUTOMATION_PROJECT_ID, installAutomationShim } from '../../_fixtures/automation'
import { installConnectionHealthFake } from '../../_fixtures/connection-health'
import { DevRailShell } from '../../_fixtures/rail-shell'

const BASE = '/dev/automation'

installConnectionHealthFake()

if (process.env.NODE_ENV === 'development') installAutomationShim()

export default function AutomationDevPage({ params }: { params: Promise<{ place?: string[] }> }): JSX.Element {
  if (process.env.NODE_ENV !== 'development') {
    notFound()
  }
  const { place } = use(params)
  const recommended = place?.[0] === 'recommended'
  const pathname = recommended ? `${BASE}/recommended` : BASE
  return (
    <I18nProvider initialLocale="de">
      <AutomationPreviewLinks>
        <DevRailShell projectId={AUTOMATION_PROJECT_ID} projectName="Wohnbau Seestadt C4" pathname="/app/projects/p1/automation">
          <main data-testid="automation-preview" className="bg-background text-foreground flex min-h-0 flex-1 flex-col">
            <ProjectSectionFrame
              projectId={AUTOMATION_PROJECT_ID}
              projectName="Wohnbau Seestadt C4"
              pathname="/app/projects/p1/automation"
            >
              {recommended ? (
                <RecommendedPanel projectId={AUTOMATION_PROJECT_ID} canManageJobs basePath={BASE} pathname={pathname} />
              ) : (
                <TasksPanel projectId={AUTOMATION_PROJECT_ID} canManageJobs basePath={BASE} pathname={pathname} />
              )}
            </ProjectSectionFrame>
          </main>
        </DevRailShell>
      </AutomationPreviewLinks>
    </I18nProvider>
  )
}
