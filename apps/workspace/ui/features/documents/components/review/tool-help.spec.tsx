import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, within } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { MeasureHelp } from './measure/measure-help'

const help = (touch = false, onSheet = false) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <MeasureHelp touch={touch} onSheet={onSheet} />
    </I18nProvider>
  )

describe('how to measure', () => {
  it('leaves the rectangle and the keys out on touch, and says where a page without a scale measures', async () => {
    help(true, true)
    await userEvent.click(screen.getByRole('button', { name: 'So messen Sie' }))
    const card = screen.getByTestId('measure-help-card')
    expect(within(card).queryByTestId('measure-help-rectangle')).toBeNull()
    expect(within(card).getByTestId('measure-help-area')).toHaveTextContent('„Fläche schließen“')
    expect(card).not.toHaveTextContent('Esc')
    expect(within(card).getByTestId('measure-help-note')).toHaveTextContent(
      'gemessen wird auf dem Blatt, in mm'
    )
  })

  it('takes ? from the shortcut sheet while the tool is in hand', () => {
    const sheet = vi.fn()
    const shell = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && event.key === '?') sheet()
    }
    window.addEventListener('keydown', shell)
    help()
    fireEvent.keyDown(window, { key: '?' })
    expect(screen.getByTestId('measure-help-card')).toBeInTheDocument()
    expect(sheet).not.toHaveBeenCalled()
    window.removeEventListener('keydown', shell)
  })

  it('opens and closes with ?, never while typing', () => {
    help()
    fireEvent.keyDown(window, { key: '?' })
    expect(screen.getByTestId('measure-help-card')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: '?' })
    expect(screen.queryByTestId('measure-help-card')).toBeNull()
    const field = document.createElement('input')
    document.body.append(field)
    fireEvent.keyDown(field, { key: '?' })
    expect(screen.queryByTestId('measure-help-card')).toBeNull()
    field.remove()
  })
})
