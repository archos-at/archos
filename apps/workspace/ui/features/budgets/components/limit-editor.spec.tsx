import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { I18nProvider } from '@/i18n'
import { setBudgetPolicy } from '@/adapters/api/budgets-client'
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

  it('opens with the stored limit written the way the reader types it, so it can be saved unchanged', async () => {
    const user = userEvent.setup()
    render(
      <I18nProvider initialLocale="de">
        {editor('1.125000')}
      </I18nProvider>
    )
    await user.click(screen.getByRole('button', { name: 'Edit limit' }))

    expect(document.getElementById('limit-monthly-p1')).toHaveValue('1,125')
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled()
  })

  it('says so while you type a limit larger than can be saved', async () => {
    const user = userEvent.setup()
    render(editor('100'))
    await user.click(screen.getByRole('button', { name: 'Edit limit' }))
    const monthly = document.getElementById('limit-monthly-p1') as HTMLInputElement
    await user.clear(monthly)
    await user.type(monthly, '100000000')

    expect(monthly).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText(/99,999,999/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('saves on Enter, and not while a limit cannot be saved', async () => {
    const user = userEvent.setup()
    vi.mocked(setBudgetPolicy).mockClear()
    render(editor('100'))
    await user.click(screen.getByRole('button', { name: 'Edit limit' }))
    const daily = document.getElementById('limit-daily-p1') as HTMLInputElement

    await user.type(daily, 'abc{Enter}')
    expect(setBudgetPolicy).not.toHaveBeenCalled()

    await user.clear(daily)
    await user.type(daily, '7{Enter}')
    expect(setBudgetPolicy).toHaveBeenCalledTimes(1)
    expect(setBudgetPolicy).toHaveBeenCalledWith({ scope: 'project', subjectId: 'p1', dailyLimit: 7, monthlyLimit: 100 })
  })
})
