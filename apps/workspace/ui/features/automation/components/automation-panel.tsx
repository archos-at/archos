'use client'

import type { JSX } from 'react'
import { TasksPanel } from '@/features/tasks/components/tasks-panel'

interface AutomationPanelProps {
  projectId: string
  canManageJobs: boolean
  basePath?: string
  pathname?: string
}

export function AutomationPanel({
  projectId,
  canManageJobs,
  basePath,
  pathname,
}: AutomationPanelProps): JSX.Element {
  return (
    <div className="h-full min-h-0 overflow-hidden">
      <TasksPanel
        projectId={projectId}
        canManageJobs={canManageJobs}
        basePath={basePath}
        pathname={pathname}
      />
    </div>
  )
}
