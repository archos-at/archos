import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { LimitEditor } from './limit-editor'

vi.mock('@/adapters/api/budgets-client', () => ({ setBudgetPolicy: vi.fn(), removeBudgetPolicy: vi.fn() }))

const editor = (monthlyLimit: string) => (
  <LimitEditor
    scope="project"
    subjectId="p1"
    current={{ dailyLimit: null, monthlyLimit }}
    unitWord="EUR"
    onSaved={vi.fn(async () => undefined)}
    trigger={<button type="button">Edit limit</button>}
  />
)

describe('the limit dialog (LimitEditor)', () => {
  it('fills its fields from the stored limit when it opens', async () => {
    const user = userEvent.setup()
    render(editor('100'))
    await user.click(screen.getByRole('button', { name: 'Edit limit' }))
    expect(document.getElementById('limit-monthly-p1')).toHaveValue('100')
  })

  it('keeps what you typed when the page refreshes the stored limit underneath', async () => {
    const user = userEvent.setup()
    const { rerender } = render(editor('100'))
    await user.click(screen.getByRole('button', { name: 'Edit limit' }))
    const monthly = document.getElementById('limit-monthly-p1') as HTMLInputElement
    await user.clear(monthly)
    await user.type(monthly, '250')

    rerender(editor('100'))

    expect(monthly).toHaveValue('250')
  })
})
