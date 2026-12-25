import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { CadOfficeReports, CadOfficeReportsStanding } from '@/lib/cad/machine-telemetry'
import { OfficeReportsCard } from './office-reports'

const unchosen: CadOfficeReportsStanding = { level: 'on', set: null }
const draw = (canEdit: boolean, save = vi.fn((choice: CadOfficeReports) => Promise.resolve({ level: choice.level, set: { chosenAt: '2026-12-25T09:00:00Z', by: 'Anna Berger' } }))) => {
  render(
    <I18nProvider initialLocale="de">
      <OfficeReportsCard initial={unchosen} canEdit={canEdit} save={save} />
    </I18nProvider>
  )
  return save
}

afterEach(cleanup)

describe('what the office lets its computers report', () => {
  it('saves the level chosen for all computers and names who chose it', async () => {
    const save = draw(true)
    const button = screen.getByRole('button', { name: 'Speichern' })
    expect(button).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Nur Fehler'))
    fireEvent.click(button)
    await waitFor(() => expect(save).toHaveBeenCalledWith({ level: 'errors' }))
    expect(await screen.findByText(/Gewählt von Anna Berger/)).toBeInTheDocument()
  })

  it('says the IT may set less per computer and leads to its text', () => {
    draw(true)
    expect(screen.getByTestId('office-reports')).toHaveTextContent('Je Rechner kann Ihre IT weniger einstellen')
    expect(screen.getByRole('link', { name: 'Text für die IT' })).toHaveAttribute('href', '#office-it-text')
  })

  it('shows the choice without a way to change it to a member who does not manage the settings', () => {
    draw(false)
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
    expect(screen.getByLabelText('Nutzung und Fehler')).toBeDisabled()
  })
})
