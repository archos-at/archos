import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { PageIconField } from './page-icon'

const show = (icon: string | null, editable = true) => {
  const onChange = vi.fn()
  render(
    <I18nProvider initialLocale="de">
      <PageIconField icon={icon} editable={editable} onChange={onChange} />
    </I18nProvider>
  )
  return onChange
}

describe('the icon of a page', () => {
  it('is searched by a word and taken with Enter', async () => {
    const onChange = show(null)
    await userEvent.click(screen.getByRole('button', { name: 'Symbol hinzufügen' }))
    await userEvent.type(screen.getByLabelText('Symbol suchen'), 'kran{Enter}')
    expect(onChange.mock.calls).toEqual([['🏗️']])
    expect(screen.queryByTestId('page-icon-picker')).not.toBeInTheDocument()
  })

  it('is reached from the search with one arrow, and the field of icons takes one Tab stop', async () => {
    const onChange = show('🏠')
    await userEvent.click(screen.getByRole('button', { name: 'Symbol ändern' }))
    await userEvent.keyboard('{ArrowDown}')
    const first = screen.getByRole('button', { name: /^Haus Dach/ })
    expect(document.activeElement).toBe(first)
    expect(screen.getByRole('group', { name: 'Symbol ändern' }).querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    await userEvent.keyboard('{Enter}')
    expect(onChange.mock.calls).toEqual([['🏠']])
  })

  it('opens under a finger without a field that would bring the keyboard', async () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: query.includes('coarse'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList)
    show(null)
    await userEvent.click(screen.getByRole('button', { name: 'Symbol hinzufügen' }))
    expect(document.activeElement).toBe(screen.getByTestId('page-icon-picker'))
    matchMedia.mockRestore()
  })

  it('is taken off again', async () => {
    const onChange = show('🏠')
    await userEvent.click(screen.getByRole('button', { name: 'Symbol ändern' }))
    await userEvent.click(screen.getByRole('button', { name: 'Entfernen' }))
    expect(onChange.mock.calls).toEqual([[null]])
  })

  it('is only shown to those who may not change it', () => {
    show('🏠', false)
    expect(screen.getByText('🏠')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
