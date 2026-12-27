import { render, screen } from '@/test-utils'
import { describe, expect, it } from 'vitest'
import { CAD_PLACES } from '@/components/shell/cad-places'
import { I18nProvider } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { OfficeCadWay } from './office-cad-way'

const way = (canRollOut: boolean) =>
  render(
    <I18nProvider initialLocale="de">
      <OfficeCadWay canRollOut={canRollOut} />
    </I18nProvider>
  )

describe('the way from the office settings to setting up the CAD program', () => {
  it('leads to the setup for the whole office by the name and the path it has everywhere else', () => {
    way(true)
    const { officeRollout, officeComputers } = cadCopy.messages.de.places
    expect(screen.getByRole('link', { name: officeRollout })).toHaveAttribute('href', CAD_PLACES.officeRollout.path)
    expect(screen.getByRole('link', { name: officeComputers })).toHaveAttribute('href', CAD_PLACES.officeComputers.path)
    expect(screen.getByTestId('office-cad-way')).toHaveTextContent('Archicad & Rechner')
  })

  it('offers no setup where the office has no file to install yet, only its computers', () => {
    way(false)
    expect(screen.queryByRole('link', { name: cadCopy.messages.de.places.officeRollout })).toBeNull()
    expect(screen.getByRole('link', { name: cadCopy.messages.de.places.officeComputers })).toBeInTheDocument()
  })
})
