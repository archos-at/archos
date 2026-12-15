import { describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, within } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { MeasureHelp } from './measure-help'

const help = (touch = false, onSheet = false) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <MeasureHelp touch={touch} onSheet={onSheet} />
    </I18nProvider>
  )

describe('how to measure', () => {
  it('shows the line, the area and the rectangle with their gestures and keys', async () => {
    help()
    await userEvent.click(screen.getByRole('button', { name: 'So messen Sie' }))
    const card = screen.getByTestId('measure-help-card')
    expect(within(card).getByTestId('measure-help-line')).toHaveTextContent('StreckePunkte nacheinander anklicken. Doppelklick oder Enter beendet.')
    expect(within(card).getByTestId('measure-help-area')).toHaveTextContent('Zum Schluss wieder auf den ersten Punkt klicken.')
    expect(within(card).getByTestId('measure-help-rectangle')).toHaveTextContent('Klicken und ziehen.')
    expect(card).toHaveTextContent('Esc')
    expect(within(card).queryByTestId('measure-help-sheet')).toBeNull()
  })

  it('leaves the rectangle and the keys out on touch, and says where a page without a scale measures', async () => {
    help(true, true)
    await userEvent.click(screen.getByRole('button', { name: 'So messen Sie' }))
    const card = screen.getByTestId('measure-help-card')
    expect(within(card).queryByTestId('measure-help-rectangle')).toBeNull()
    expect(within(card).getByTestId('measure-help-area')).toHaveTextContent('„Fläche schließen“')
    expect(card).not.toHaveTextContent('Esc')
    expect(within(card).getByTestId('measure-help-sheet')).toHaveTextContent('gemessen wird auf dem Blatt, in mm')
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
