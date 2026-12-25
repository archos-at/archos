import { describe, expect, it } from 'vitest'
import { render as rtlRender, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { I18nProvider } from '@/i18n'
import { densityReadout, SetbackPlanCard } from './SetbackPlanCard'

const render = (ui: ReactElement) =>
  rtlRender(
    <I18nProvider initialLocale="de" fixedLocale>
      {ui}
    </I18nProvider>
  )

const REF = { document: 'Bebauungsplan', section: '§ 3' }

describe('densityReadout', () => {
  it('derives Bebauungsgrad and GFZ from the areas and holds them to their limits', () => {
    const [coverage, density] = densityReadout({
      parcelArea: 1000,
      footprintArea: 420,
      grossFloorArea: 1350,
      coverage: { label: 'Bebauungsgrad', value: null, required: 40, unit: '%', comparator: '<=', status: 'needs_input' },
      density: { label: 'GFZ', value: null, required: 1.2, unit: '', comparator: '<=', status: 'needs_input' },
    })
    expect(coverage).toMatchObject({ value: 42, status: 'fail' })
    expect(density).toMatchObject({ value: 1.35, status: 'fail' })
  })

  it('keeps a ratio the model stated, and asks for a BGF it did not give', () => {
    const [coverage, density] = densityReadout({
      parcelArea: 1000,
      footprintArea: 300,
      grossFloorArea: null,
      coverage: { label: 'Bebauungsgrad', value: 0.3, required: 0.4, unit: '', comparator: '<=', status: 'pass' },
      density: { label: 'GFZ', value: null, required: 1.2, unit: '', comparator: '<=', status: 'pass' },
    })
    expect(coverage).toMatchObject({ value: 0.3, status: 'pass' })
    expect(density).toMatchObject({ value: null, status: 'needs_input' })
  })
})

describe('a ratio close to its limit', () => {
  const density = (grossFloorArea: number, required: number) =>
    densityReadout({
      parcelArea: 1000,
      footprintArea: null,
      grossFloorArea,
      density: { label: 'GFZ', value: null, required, unit: '', comparator: '<=', status: 'needs_input' },
    })[0]

  it('is held to the limit as computed, not as rounded', () => {
    expect(density(1204, 1.2)).toMatchObject({ value: 1.204, status: 'fail' })
    expect(density(1196, 1.2)).toMatchObject({ value: 1.2, status: 'pass' })
  })

  it('meets a limit it only misses by the rounding of the machine', () => {
    expect(
      densityReadout({
        parcelArea: 3,
        footprintArea: null,
        grossFloorArea: 0.1 + 0.2,
        density: { label: 'GFZ', value: null, required: 0.1, unit: '', comparator: '<=', status: 'needs_input' },
      })[0]
    ).toMatchObject({ value: 0.1, status: 'pass' })
  })

  it('reads differently from the limit it breaks', () => {
    render(
      <SetbackPlanCard
        title="Dichte"
        sides={[]}
        reference={REF}
        parcel_area_m2={1000}
        gross_floor_area_m2={1204}
        density={{ label: 'GFZ', value: null, required: 1.2, unit: '', comparator: '<=', status: 'needs_input' }}
      />
    )
    expect(screen.getByText('nicht erfüllt')).toBeInTheDocument()
    expect(screen.getByText(/1,204/)).toBeInTheDocument()
  })
})

describe('SetbackPlanCard readout', () => {
  it('lists the derived ratios under the plan', () => {
    render(
      <SetbackPlanCard
        title="Lageplan"
        parcel_width_m={20}
        parcel_depth_m={50}
        building_width_m={12}
        building_depth_m={30}
        sides={[]}
        reference={REF}
        coverage={{ label: 'Bebauungsgrad', value: null, required: 40, unit: '%', comparator: '<=', status: 'needs_input' }}
      />
    )
    expect(screen.getByText('Bebauungsgrad')).toBeInTheDocument()
    expect(screen.getByText(/36/)).toBeInTheDocument()
  })
})

describe('SetbackPlanCard drawing', () => {
  it('points to no north, because the card is told no orientation', () => {
    const { container } = render(
      <SetbackPlanCard
        title="Lageplan"
        parcel_width_m={20}
        parcel_depth_m={50}
        building_width_m={12}
        building_depth_m={30}
        sides={[]}
        reference={REF}
      />
    )
    expect(container.querySelector('svg[role="img"]')).not.toBeNull()
    expect(screen.queryByText('N')).not.toBeInTheDocument()
  })
})

describe('SetbackPlanCard: the computation wins', () => {
  it('computes the ratio over a stated one that disagrees, and names the stated one', () => {
    const [coverage] = densityReadout({
      parcelArea: 1000,
      footprintArea: 420,
      grossFloorArea: null,
      coverage: { label: 'Bebauungsgrad', value: 30, required: 40, unit: '%', comparator: '<=', status: 'pass' },
      stated: (value) => `angegeben: ${value}`,
    })
    expect(coverage).toMatchObject({ value: 42, status: 'fail', label: 'Bebauungsgrad (angegeben: 30)' })
  })

  it('draws no plan for a pure density question, and its verdict is the readout', () => {
    const { container } = render(
      <SetbackPlanCard
        title="Dichte"
        sides={[]}
        reference={REF}
        parcel_area_m2={800}
        gross_floor_area_m2={1450}
        density={{ label: 'GFZ', value: null, required: 1.5, unit: '', comparator: '<=', status: 'needs_input' }}
      />
    )
    expect(container.querySelector('svg[role="img"], svg rect')).toBeNull()
    expect(screen.getByText('GFZ')).toBeInTheDocument()
    expect(screen.getByText(/1,81/)).toBeInTheDocument()
  })
})
