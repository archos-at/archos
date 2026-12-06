import { render, screen } from '@/test-utils'
import { vi, describe, test, expect } from 'vitest'
import { AutomationPanel } from './automation-panel'

vi.mock('@/features/tasks/components/tasks-panel', () => ({
  TasksPanel: ({
    canManageJobs,
    canChatInProject = true,
    initialView = 'list',
  }: {
    canManageJobs: boolean
    canChatInProject?: boolean
    initialView?: string
  }) => (
    <div
      data-testid="tasks-panel"
      data-can-manage={canManageJobs}
      data-can-chat={canChatInProject}
      data-view={initialView}
    />
  ),
}))

describe('the automation section holds tasks only (ADR-0203)', () => {
  test('tasks are the whole section, with no tab for skills', () => {
    render(<AutomationPanel projectId="p1" canManageJobs />)
    expect(screen.getByTestId('tasks-panel')).toHaveAttribute('data-can-manage', 'true')
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  })

  test('a legacy schedule link opens tasks on the timetable view', () => {
    render(<AutomationPanel projectId="p1" canManageJobs={false} initialView="timetable" />)
    expect(screen.getByTestId('tasks-panel')).toHaveAttribute('data-view', 'timetable')
  })
})
