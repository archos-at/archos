import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { TaskView } from '@/lib/tasks/task-wire'

const updateJob = vi.fn()
vi.mock('@/adapters/api/jobs-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/adapters/api/jobs-client')>()),
  updateJob: (...args: unknown[]) => updateJob(...args),
}))

const { TaskTemplateOrigin } = await import('./task-template-origin')

const task: TaskView = {
  id: 't1',
  projectId: 'p1',
  name: 'Topo-Liste abgleichen',
  prompt: 'Gleiche die Topo-Listen ab.',
  skillName: null,
  output: 'chat',
  dataSources: null,
  grounding: null,
  pinnedAt: null,
  templateId: 'tpl-1',
  template: { id: 'tpl-1', name: 'Topo-Liste', source: 'office', follows: true },
  enabled: true,
  scheduleCron: null,
  scheduleTimezone: 'Europe/Vienna',
  dueAt: null,
  nextRunAt: null,
  lastRunAt: null,
  createdBy: 'u1',
  createdAt: '2026-11-20T09:00:00.000Z',
  updatedAt: '2026-11-20T09:00:00.000Z',
}

beforeEach(() => {
  updateJob.mockReset()
})

describe('where a task’s instructions come from', () => {
  test('a task that follows its template says so, and customizing opens the editor', () => {
    const onEdit = vi.fn()
    render(<TaskTemplateOrigin projectId="p1" task={task} canManage onChanged={vi.fn()} onEdit={onEdit} />)
    expect(screen.getByTestId('task-template-origin')).toHaveTextContent('Follows the template “Topo-Liste” from your office')
    fireEvent.click(screen.getByTestId('task-template-customize'))
    expect(onEdit).toHaveBeenCalledWith(task)
  })

  test('a customized task follows the template again only after the confirmation', async () => {
    const own = { ...task, template: { ...task.template!, follows: false } }
    const back = { ...task, prompt: 'Vorlage' }
    updateJob.mockResolvedValue(back)
    const onChanged = vi.fn()
    render(<TaskTemplateOrigin projectId="p1" task={own} canManage onChanged={onChanged} onEdit={vi.fn()} />)
    expect(screen.getByTestId('task-template-origin')).toHaveTextContent('Changes to the template do not reach this task.')
    fireEvent.click(screen.getByTestId('task-template-follow'))
    expect(updateJob).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Follow the template' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(back))
    expect(updateJob).toHaveBeenCalledWith('p1', 't1', { followTemplate: true })
  })

  test('a task from no template shows nothing', () => {
    render(<TaskTemplateOrigin projectId="p1" task={{ ...task, template: null }} canManage onChanged={vi.fn()} onEdit={vi.fn()} />)
    expect(screen.queryByTestId('task-template-origin')).toBeNull()
  })
})
