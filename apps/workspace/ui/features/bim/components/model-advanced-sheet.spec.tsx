import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { BimSubjectReadings } from '@/lib/bim/reading-types'
import type { BimRoomSchedule } from '@/lib/bim/schedule'
import { ModelAdvancedSheet, type ModelAdvancedSheetProps } from './model-advanced-sheet'
import { model } from './model-view.fixtures'

const RULE: BimSubjectReadings = {
  ruleId: 'oib2-fire-resistance-load-bearing',
  titleDe: 'Tragende Bauteile: Feuerwiderstand',
  read: 0,
  unread: 1,
  readings: [],
  unknowns: [],
  truncated: false,
  missing: [],
}

const SIGNED = {
  ruleId: RULE.ruleId,
  modelId: 'm-1',
  confirmedBy: 'user_01HZ',
  confirmedByName: 'Anna Muster',
  note: null,
  confirmedAt: '2026-03-02T09:00:00.000Z',
}

const TOTALS = { roomsWithoutArea: 0, netFloorArea: 12, grossFloorArea: 14, netVolume: 30 }

const SCHEDULE: BimRoomSchedule = {
  storeys: [
    {
      ...TOTALS,
      storeyName: 'Erdgeschoss',
      elevation: 0,
      rooms: [{ ...TOTALS, globalId: 'g-room', name: 'Bad', storeyName: 'Erdgeschoss', category: null, height: 2.5 }],
    },
  ],
  totals: { ...TOTALS, rooms: 1 },
  units: { area: 'm²', volume: 'm³', length: 'm' },
}

const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response

const served = { signOffs: () => answer({ confirmations: [SIGNED] }) }

const fetchMock = vi.fn(async (input: string, _init?: RequestInit): Promise<Response> => {
  if (input.endsWith('/bim/checks')) return served.signOffs()
  if (input.endsWith('/query')) return answer({ compliance: [RULE], schedule: SCHEDULE, takeoff: [] })
  return answer({ facts: {} })
})

beforeEach(() => {
  vi.clearAllMocks()
  served.signOffs = () => answer({ confirmations: [SIGNED] })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

function sheet(overrides: Partial<ModelAdvancedSheetProps> = {}) {
  return (
    <ModelAdvancedSheet
      onClose={vi.fn()}
      projectId="p1"
      model={model()}
      models={[model()]}
      elements={[]}
      tab="compliance"
      onTabChange={vi.fn()}
      storey={null}
      onSelectStorey={vi.fn()}
      selectedGlobalId={null}
      onSelectElement={vi.fn()}
      onShowElements={vi.fn()}
      onOpenModel={vi.fn()}
      {...overrides}
    />
  )
}

describe('ModelAdvancedSheet — signed rules', () => {
  it('says that the signatures could not be read, takes no new one over them, and reads them again', async () => {
    served.signOffs = () => answer({}, 500)
    render(sheet())

    expect(await screen.findByText(/confirmations recorded for this project could not be read/)).toBeInTheDocument()
    expect(await screen.findByText('Tragende Bauteile')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm as met yourself' })).not.toBeInTheDocument()

    served.signOffs = () => answer({ confirmations: [SIGNED] })
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/Confirmed by Anna Muster/)).toBeInTheDocument()
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument()
  })
})

describe('ModelAdvancedSheet — rooms', () => {
  it('selects a clicked room while the element list is still missing it', async () => {
    const onSelectElement = vi.fn()
    render(sheet({ tab: 'quantities', elements: [], onSelectElement }))

    await userEvent.click(await screen.findByRole('button', { name: 'Bad' }))
    expect(onSelectElement).toHaveBeenCalledWith(expect.objectContaining({ globalId: 'g-room' }))
  })
})

describe('ModelAdvancedSheet — revisions of one name in several folders', () => {
  const revision = (number: number) =>
    model({ id: `m-${number}`, documentId: `doc-${number}`, filename: 'Modell.ifc', arrivedAt: `2026-0${number}-01T00:00:00.000Z` })
  const models = [revision(3), revision(2), revision(1)]
  const compared = () =>
    fetchMock.mock.calls
      .map(([url, init]) => ({ url, body: init?.body ? JSON.parse(String(init.body)) : null }))
      .filter((call) => call.body?.op === 'compare')

  it('opens the clicked revision, not the newest of that name', async () => {
    const onOpenModel = vi.fn()
    render(sheet({ tab: 'revisions', model: revision(3), models, onOpenModel }))

    await userEvent.click(screen.getByRole('button', { name: /Revision 2/ }))
    expect(onOpenModel).toHaveBeenCalledWith(expect.objectContaining({ id: 'm-2' }))
  })

  it('compares the clicked revision with its predecessor once that revision is open', async () => {
    const onOpenModel = vi.fn()
    const { rerender } = render(sheet({ tab: 'revisions', model: revision(3), models, onOpenModel }))

    await userEvent.click(screen.getAllByTestId('bim-revision-compare')[1]!)
    expect(onOpenModel).toHaveBeenCalledWith(expect.objectContaining({ id: 'm-2' }))
    expect(compared()).toEqual([])

    rerender(sheet({ tab: 'revisions', model: revision(2), models, onOpenModel }))
    await waitFor(() => expect(compared()).toHaveLength(1))
    expect(compared()[0]).toMatchObject({ url: '/api/bim/models/m-2/query', body: { baseModelId: 'm-1' } })
  })
})

describe('ModelAdvancedSheet — closing', () => {
  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate
  })

  it('fades out where it stood, out of reach and no longer covering the drawing', async () => {
    const fade: { onfinish?: () => void } = {}
    HTMLElement.prototype.animate = vi.fn(() => fade as unknown as Animation) as never
    const stage = (open: boolean) => <main>{open && sheet()}</main>
    const { rerender, container } = render(stage(true))
    expect(container.querySelectorAll('[data-viewer-cover]')).toHaveLength(1)

    rerender(stage(false))

    await waitFor(() => expect(container.querySelector('[inert]')).not.toBeNull())
    expect(container.querySelectorAll('[data-viewer-cover]')).toHaveLength(0)
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    fade.onfinish?.()
    expect(container.querySelector('main')).toBeEmptyDOMElement()
  })
})
