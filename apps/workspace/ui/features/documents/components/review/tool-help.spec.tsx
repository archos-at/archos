import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, within } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { AnnotateHelp } from './annotate-help'
import { MeasureHelp } from './measure/measure-help'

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
    expect(within(card).getByTestId('measure-help-line')).toHaveTextContent(
      'StreckePunkte nacheinander anklicken. Doppelklick oder Enter beendet.'
    )
    expect(within(card).getByTestId('measure-help-area')).toHaveTextContent(
      'Zum Schluss wieder auf den ersten Punkt klicken.'
    )
    expect(within(card).getByTestId('measure-help-rectangle')).toHaveTextContent(
      'Klicken und ziehen.'
    )
    expect(card).toHaveTextContent('Strggedrückt halten')
    expect(card).not.toHaveTextContent('⌘')
    expect(card).toHaveTextContent('Esc')
    expect(within(card).queryByTestId('measure-help-note')).toBeNull()
  })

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

describe('how to annotate', () => {
  it('shows the point and the frame, what follows, and Esc', async () => {
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <AnnotateHelp touch={false} />
      </I18nProvider>
    )
    await userEvent.click(screen.getByRole('button', { name: 'So setzen Sie Anmerkungen' }))
    const card = screen.getByTestId('annotate-help-card')
    expect(within(card).getByTestId('annotate-help-pin')).toHaveTextContent(
      'PunktAuf die Stelle klicken.'
    )
    expect(within(card).getByTestId('annotate-help-frame')).toHaveTextContent(
      'BereichEinen Rahmen um das Detail ziehen.'
    )
    expect(within(card).getByTestId('annotate-help-note')).toHaveTextContent(
      'Danach schreiben Sie Ihre Anmerkung'
    )
    expect(card).toHaveTextContent('Escabbrechen')
  })

  it('tells a finger to tap and frame, without keys', async () => {
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <AnnotateHelp touch />
      </I18nProvider>
    )
    await userEvent.click(screen.getByRole('button', { name: 'So setzen Sie Anmerkungen' }))
    const card = screen.getByTestId('annotate-help-card')
    expect(within(card).getByTestId('annotate-help-pin')).toHaveTextContent(
      'Auf die Stelle tippen.'
    )
    expect(within(card).getByTestId('annotate-help-frame')).toHaveTextContent('Mit einem Finger')
    expect(card).not.toHaveTextContent('Esc')
  })

  it('beside the rail is a small „?“ disc, not a glyph, and opens the same card', async () => {
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <AnnotateHelp touch={false} place="rail" />
      </I18nProvider>
    )
    const disc = screen.getByRole('button', { name: 'So setzen Sie Anmerkungen' })
    expect(disc).toHaveTextContent('?')
    expect(disc.querySelector('svg')).toBeNull()
    await userEvent.click(disc)
    expect(screen.getByTestId('annotate-help-card')).toHaveTextContent('Escabbrechen')
  })
})
