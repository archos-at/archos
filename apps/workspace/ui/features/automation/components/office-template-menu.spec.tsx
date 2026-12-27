import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { TaskTemplateView } from '@/lib/task-templates/wire'
import { OfficeTemplateMenu } from './office-template-menu'

const editTaskTemplate = vi.fn()
const deleteTaskTemplate = vi.fn()

vi.mock('@/adapters/api/jobs-client', () => ({
  editTaskTemplate: (...args: unknown[]) => editTaskTemplate(...args),
  deleteTaskTemplate: (...args: unknown[]) => deleteTaskTemplate(...args),
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const TEMPLATE: TaskTemplateView = {
  id: '7e0f0b2c-0000-4000-8000-000000000001',
  source: 'office',
  name: 'Topo-Liste abgleichen',
  description: null,
  category: 'compare',
  skillName: 'listen-abgleich',
  prompt: 'Gleiche die Topo-Listen ab.',
  grounding: { minDocuments: 2, guideline: 'none', guidelines: [] },
  cadence: 'manual',
  scheduleCron: null,
  createdByName: 'M. Gerner',
  createdAt: '2026-11-12T09:00:00.000Z',
  canEdit: true,
  usedBy: 2,
}

function openMenu(): void {
  const trigger = screen.getByTestId('template-manage')
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
}

describe('OfficeTemplateMenu', () => {
  beforeEach(() => {
    editTaskTemplate.mockReset()
    deleteTaskTemplate.mockReset()
  })

  test('saves a new name and hands the saved template back', async () => {
    const saved = { ...TEMPLATE, name: 'Topoliste prüfen' }
    editTaskTemplate.mockResolvedValue(saved)
    const onChanged = vi.fn()
    render(<OfficeTemplateMenu projectId="p1" template={TEMPLATE} onChanged={onChanged} onDeleted={vi.fn()} />)

    openMenu()
    fireEvent.click(await screen.findByTestId('template-edit'))
    const name = await screen.findByLabelText('Name')
    fireEvent.change(name, { target: { value: '  Topoliste prüfen ' } })
    fireEvent.click(screen.getByTestId('template-edit-save'))

    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(saved))
    expect(editTaskTemplate).toHaveBeenCalledWith('p1', TEMPLATE.id, {
      name: 'Topoliste prüfen',
      description: null,
      category: 'compare',
      prompt: 'Gleiche die Topo-Listen ab.',
    })
  })

  test('deletes only after the confirmation', async () => {
    deleteTaskTemplate.mockResolvedValue(undefined)
    const onDeleted = vi.fn()
    render(<OfficeTemplateMenu projectId="p1" template={TEMPLATE} onChanged={vi.fn()} onDeleted={onDeleted} />)

    openMenu()
    fireEvent.click(await screen.findByTestId('template-delete'))
    expect(deleteTaskTemplate).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete template' }))

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(TEMPLATE.id))
    expect(deleteTaskTemplate).toHaveBeenCalledWith('p1', TEMPLATE.id)
  })
})
