import { describe, expect, it } from 'vitest'
import { render as rtlRender, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { I18nProvider } from '@/i18n'
import { LimitBar } from './kit'
import { DimensionDiagramCard } from './DimensionDiagramCard'
import { SetbackPlanCard } from './SetbackPlanCard'
import { DaylightIncidenceCard } from './DaylightIncidenceCard'

const render = (ui: ReactElement) =>
  rtlRender(
    <I18nProvider initialLocale="de" fixedLocale>
      {ui}
    </I18nProvider>
  )

describe('DimensionDiagramCard', () => {
  it('shows an unknown door width as "fehlende Angabe", never a number', () => {
    render(
      <DimensionDiagramCard
        title="Türe – lichte Durchgangsbreite"
        shape="door"
        dimensions={[
          {
            label: 'lichte Durchgangsbreite',
            value: null,
            required: 80,
            unit: 'cm',
            comparator: '>=',
            status: 'needs_input',
          },
          {
            label: 'Durchgangshöhe',
            value: 210,
            required: 200,
            unit: 'cm',
            comparator: '>=',
            status: 'pass',
          },
        ]}
        reference={{ document: 'OIB-Richtlinie 4', section: 'Pkt. 2.1.3' }}
      />
    )

    expect(screen.getAllByText('fehlende Angabe').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Angabe fehlt')).toBeInTheDocument()
    expect(screen.getAllByText('210 cm').length).toBeGreaterThanOrEqual(1)
  })
})

describe('SetbackPlanCard', () => {
  it('marks a failing side red and lists every side check', () => {
    render(
      <SetbackPlanCard
        title="Abstandsflächen – Lageplan"
        parcel_width_m={20}
        parcel_depth_m={32}
        building_width_m={12}
        building_depth_m={10}
        sides={[
          { side: 'front', required_m: 5, actual_m: 6, status: 'pass' },
          { side: 'back', required_m: 3, actual_m: 16, status: 'pass' },
          { side: 'left', required_m: 3, actual_m: 2, status: 'fail' },
          { side: 'right', required_m: 3, actual_m: 6, status: 'pass' },
        ]}
        reference={{ document: 'NÖ Bauordnung 2014', section: '§ 50' }}
      />
    )

    expect(screen.getByText('Grundstück 20 × 32 m')).toBeInTheDocument()
    expect(screen.getByText('Abstand links')).toBeInTheDocument()
    expect(screen.getByText('nicht erfüllt')).toBeInTheDocument()
    expect(
      screen.getByText('Mindestens ein Abstand unterschreitet das geforderte Maß.')
    ).toBeInTheDocument()
  })
})

describe('DaylightIncidenceCard', () => {
  it('draws the 45° line, derives the 10% glass requirement, and passes a low obstruction', () => {
    render(
      <DaylightIncidenceCard
        title="Belichtung – freier Lichteinfall"
        room_floor_area_m2={20}
        glass_area={{
          label: 'Lichteintrittsfläche',
          value: 2.4,
          required: null,
          unit: 'm²',
          comparator: '>=',
          status: 'pass',
        }}
        window_sill_height_m={0.9}
        window_head_height_m={2.3}
        obstruction={{ distance_m: 8, height_m: 6, label: 'Gegenüberliegendes Gebäude' }}
        reference={{ document: 'OIB-Richtlinie 3', section: 'Pkt. 9.1', edition: 'Ausgabe Mai 2023' }}
      />
    )

    expect(screen.getByText('45°')).toBeInTheDocument()
    expect(screen.getByText('Gegenüberliegendes Gebäude')).toBeInTheDocument()
    expect(screen.getByText(/Bodenfläche 20 m²/)).toBeInTheDocument()
    expect(screen.getAllByText(/≥ 2 m²/).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('erfüllt')).toBeInTheDocument()
    expect(screen.getByText('OIB-Richtlinie 3')).toBeInTheDocument()
  })

  it('fails when the obstruction pierces the 45° cone and flags a missing sill', () => {
    render(
      <DaylightIncidenceCard
        title="Belichtung – Verschattung"
        glass_area={{
          label: 'Lichteintrittsfläche',
          value: null,
          required: null,
          status: 'needs_input',
        }}
        window_sill_height_m={null}
        window_head_height_m={2.4}
        obstruction={{ distance_m: 6, height_m: 10, label: 'Nachbargebäude' }}
        reference={{ document: 'OIB-Richtlinie 3', section: 'Pkt. 9.1' }}
      />
    )

    expect(
      screen.getByText('Die Verschattung durchdringt den 45°-Lichteinfallskegel.')
    ).toBeInTheDocument()
    expect(screen.getByText('nicht erfüllt')).toBeInTheDocument()
    expect(screen.getAllByText('fehlende Angabe').length).toBeGreaterThanOrEqual(2)
  })
})

describe('a measured number carries where it came from', () => {
  it('separates our measurement from the architect’s own statement', () => {
    render(
      <DimensionDiagramCard
        title="Türdurchgang"
        shape="door"
        dimensions={[
          {
            label: 'Rohbaulichte',
            value: 90,
            required: 80,
            unit: 'cm',
            comparator: '>=',
            status: 'pass',
            provenance: 'computed',
            tolerance: 0.5,
          },
          {
            label: 'Türhöhe laut Schedule',
            value: 211,
            required: 200,
            unit: 'cm',
            comparator: '>=',
            status: 'pass',
            provenance: 'declared',
          },
        ]}
        reference={{ document: 'OIB-Richtlinie 4', section: 'Pkt. 2.1' }}
      />
    )

    expect(screen.getByText('gemessen')).toBeInTheDocument()
    expect(screen.getByText('±0,5 cm')).toBeInTheDocument()
    expect(screen.getByText('laut Modell')).toBeInTheDocument()
  })

  it('shows no band for a declared figure, because the tolerance is not ours', () => {
    render(
      <DimensionDiagramCard
        title="Türdurchgang"
        shape="door"
        dimensions={[
          {
            label: 'Türbreite',
            value: 90,
            unit: 'cm',
            status: 'pass',
            provenance: 'declared',
            tolerance: 0.5,
          },
        ]}
        reference={{ document: 'OIB-Richtlinie 4' }}
      />
    )

    expect(screen.getByText('laut Modell')).toBeInTheDocument()
    expect(screen.queryByText('±0,5 cm')).not.toBeInTheDocument()
  })
})

describe('the tolerance band against the limit', () => {
  it('says the check is undecided when the band straddles the limit', () => {
    render(
      <LimitBar
        check={{
          label: 'Heizwärmebedarf',
          value: 54,
          required: 55,
          unit: 'kWh/(m²a)',
          comparator: '<=',
          status: 'warning',
          provenance: 'computed',
          tolerance: 3,
        }}
      />
    )

    expect(screen.getByText(/Messtoleranz reicht über den Grenzwert/)).toBeInTheDocument()
    expect(screen.getByText(/genauer aufmessen/)).toBeInTheDocument()
  })

  it('stays quiet when the whole band satisfies an inclusive limit', () => {
    render(
      <LimitBar
        check={{
          label: 'Heizwärmebedarf',
          value: 50,
          required: 55,
          unit: 'kWh/(m²a)',
          comparator: '<=',
          status: 'pass',
          provenance: 'computed',
          tolerance: 5,
        }}
      />
    )
    expect(screen.queryByText(/Messtoleranz reicht über den Grenzwert/)).not.toBeInTheDocument()
  })

  it('still warns at the same endpoint when the limit points the other way', () => {
    render(
      <LimitBar
        check={{
          label: 'Breite',
          value: 50,
          required: 55,
          unit: 'cm',
          comparator: '>=',
          status: 'warning',
          provenance: 'computed',
          tolerance: 5,
        }}
      />
    )
    expect(screen.getByText(/Messtoleranz reicht über den Grenzwert/)).toBeInTheDocument()
  })

  it('says nothing about crossing when no comparator gives the limit a direction', () => {
    render(<LimitBar check={{ label: 'Breite', value: 54, required: 55, unit: 'cm', status: 'warning',
                              provenance: 'computed', tolerance: 3 }} />)
    expect(screen.queryByText(/Messtoleranz reicht über den Grenzwert/)).not.toBeInTheDocument()
    expect(screen.getByText('±3 cm')).toBeInTheDocument()
  })
})

describe('a drawing fits the card it is printed in', () => {

  it('caps how far a narrow drawing is blown up, in proportion to how it was drawn', () => {
    const { container } = render(
      <DimensionDiagramCard
        title="Wendekreis"
        shape="turning_circle"
        dimensions={[
          { label: 'Durchmesser', value: 150, required: 150, unit: 'cm', comparator: '>=', status: 'pass' },
        ]}
      />
    )

    const svg = container.querySelector('svg[role="img"]') as SVGSVGElement
    const viewW = Number(svg.getAttribute('viewBox')!.split(' ')[2])
    const maxWidth = Number.parseFloat(svg.style.maxWidth)

    expect(maxWidth).toBeGreaterThan(viewW)
    expect(maxWidth / viewW).toBeLessThanOrEqual(1.5)
  })
})
