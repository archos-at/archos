import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IfcProfileSuggestions, IfcQuantityTakeoff, IfcRoomSchedule } from './ifc-model-tables'
import type { BimQuantityRow, BimRoomSchedule } from '@/lib/bim/schedule'

const SCHEDULE: BimRoomSchedule = {
  storeys: [
    {
      storeyName: 'Erdgeschoss',
      elevation: 0,
      rooms: [
        {
          globalId: 'g-wohnen',
          name: 'Wohnzimmer',
          storeyName: 'Erdgeschoss',
          category: 'INTERNAL',
          netFloorArea: 32,
          grossFloorArea: 34.5,
          netVolume: 80,
          height: 2.5,
        },
        {
          globalId: 'g-bad',
          name: 'Bad',
          storeyName: 'Erdgeschoss',
          category: 'INTERNAL',
          netFloorArea: null,
          grossFloorArea: null,
          netVolume: null,
          height: null,
        },
      ],
      netFloorArea: 32,
      grossFloorArea: 34.5,
      netVolume: 80,
      roomsWithoutArea: 1,
    },
  ],
  totals: {
    rooms: 2,
    roomsWithoutArea: 1,
    netFloorArea: 32,
    grossFloorArea: 34.5,
    netVolume: 80,
  },
  units: { area: 'm²', volume: 'm³', length: 'm' },
}

const EMPTY_SCHEDULE: BimRoomSchedule = {
  storeys: [],
  totals: { rooms: 0, roomsWithoutArea: 0, netFloorArea: null, grossFloorArea: null, netVolume: null },
  units: { area: 'm²', volume: 'm³', length: 'm' },
}

describe('IfcRoomSchedule', () => {
  it('states how many rooms the total leaves out, at the top and per storey', () => {
    render(
      <IfcRoomSchedule schedule={SCHEDULE} isLoading={false} error={null} filename="haus-a.ifc" />
    )
    expect(
      screen.getByText('Rooms with no published area: 1 — not included in these totals.')
    ).toBeInTheDocument()
    expect(screen.getByText('1 without area')).toBeInTheDocument()
  })

  it('shows a missing area as missing, never as zero', () => {
    render(
      <IfcRoomSchedule schedule={SCHEDULE} isLoading={false} error={null} filename="haus-a.ifc" />
    )
    const bad = screen.getByText('Bad').closest('tr')
    expect(within(bad!).getAllByText('—')).toHaveLength(2)
    expect(within(bad!).queryByText('0')).not.toBeInTheDocument()
  })

  it('offers no CSV for a model with no rooms, and says why', () => {
    render(
      <IfcRoomSchedule
        schedule={EMPTY_SCHEDULE}
        isLoading={false}
        error={null}
        filename="haus-a.ifc"
      />
    )
    expect(screen.getByText('This model contains no rooms (IfcSpace).')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'CSV' })).not.toBeInTheDocument()
  })

  it('reports a failed load instead of an empty table', () => {
    render(
      <IfcRoomSchedule
        schedule={null}
        isLoading={false}
        error="load-failed"
        filename="haus-a.ifc"
      />
    )
    expect(screen.getByText('The room schedule could not be loaded.')).toBeInTheDocument()
  })
})

const TAKEOFF: BimQuantityRow[] = [
  { group: 'IfcWall · Stahlbeton', elements: 2, value: 46.5, missing: 0 },
  { group: 'IfcWall · (ohne Material)', elements: 1, value: null, missing: 1 },
]

describe('IfcQuantityTakeoff', () => {
  const noop = (): void => {}

  it('shows the sum and, beside it, how many elements published nothing', () => {
    render(
      <IfcQuantityTakeoff
        units={{ area: 'm²', volume: 'm³', length: 'm' }}
        rows={TAKEOFF}
        isLoading={false}
        error={null}
        quantity="NetSideArea"
        onQuantityChange={noop}
        byMaterial
        onByMaterialChange={noop}
      />
    )
    expect(screen.getByText('46.5')).toBeInTheDocument()
    expect(
      screen.getByText('Elements with no published value for this quantity: 1.')
    ).toBeInTheDocument()
    expect(screen.getByText('(1 without value)')).toBeInTheDocument()
  })

  it('changes the quantity being summed', async () => {
    const onQuantityChange = vi.fn()
    render(
      <IfcQuantityTakeoff
        units={{ area: 'm²', volume: 'm³', length: 'm' }}
        rows={TAKEOFF}
        isLoading={false}
        error={null}
        quantity="NetSideArea"
        onQuantityChange={onQuantityChange}
        byMaterial={false}
        onByMaterialChange={noop}
      />
    )
    await userEvent.click(screen.getByRole('combobox', { name: 'Quantity' }))
    await userEvent.click(screen.getByRole('option', { name: 'Net volume' }))
    expect(onQuantityChange).toHaveBeenCalledWith('NetVolume')
  })
})

describe('IfcProfileSuggestions', () => {

  it('says the model supports nothing rather than showing an empty list', () => {
    render(
      <IfcProfileSuggestions suggestions={[]} isLoading={false} error={null} askHref="/x" />
    )
    expect(screen.getByText('No project data can be derived from this model.')).toBeInTheDocument()
  })
})
