'use client'

import type { JSX } from 'react'
import { TasksPanel } from '@/features/tasks/components/tasks-panel'
import type { TasksView } from '@/features/tasks/lib/tasks-view'

interface AutomationPanelProps {
  projectId: string
  canManageJobs: boolean
  canChatInProject?: boolean
  initialView?: TasksView
  basePath?: string
  pathname?: string
}

export function AutomationPanel({
  projectId,
  canManageJobs,
  canChatInProject = true,
  initialView = 'list',
  basePath,
  pathname,
}: AutomationPanelProps): JSX.Element {
  return (
    <div className="h-full min-h-0 overflow-hidden">
      <TasksPanel
        projectId={projectId}
        canManageJobs={canManageJobs}
        canChatInProject={canChatInProject}
        initialView={initialView}
        basePath={basePath}
        pathname={pathname}
      />
    </div>
  )
}
