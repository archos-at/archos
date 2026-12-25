import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import {
  IfcComplianceCard,
  IfcDiffCard,
  IfcElementCard,
  IfcScheduleCard,
} from './IfcDataCards'

const MODELS = {
  models: [
    {
      id: 'model-v2',
      documentId: 'doc-v2',
      projectId: 'p1',
      filename: 'haus-a_v2.ifc',
      status: 'ready',
      schemaVersion: 'IFC4',
      elementCount: 120,
      errorMessage: null,
      summary: null,
      arrivedAt: '2026-02-11T09:00:00.000Z',
    },
    {
      id: 'model-v1',
      documentId: 'doc-v1',
      projectId: 'p1',
      filename: 'haus-a.ifc',
      status: 'ready',
      schemaVersion: 'IFC4',
      elementCount: 100,
      errorMessage: null,
      summary: null,
      arrivedAt: '2026-01-08T09:00:00.000Z',
    },
  ],
}

const SCHEDULE = {
  schedule: {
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
        ],
        netFloorArea: 32,
        grossFloorArea: 34.5,
        netVolume: 80,
        roomsWithoutArea: 2,
      },
    ],
    totals: {
      rooms: 3,
      roomsWithoutArea: 2,
      netFloorArea: 32,
      grossFloorArea: 34.5,
      netVolume: 80,
    },
    units: { area: 'm²', volume: 'm³', length: 'm' },
  },
}

const ELEMENT = {
  element: {
    globalId: '1kTvXnbbzCWw8lcMd1dR4o',
    expressId: 42,
    ifcType: 'IfcWallStandardCase',
    name: 'AW 38',
    description: null,
    predefinedType: null,
    objectType: null,
    tag: 'W-01',
    typeName: 'AW 38 Stahlbeton',
    storeyName: 'Erdgeschoss',
    materials: ['Stahlbeton'],
    classifications: [],
    properties: { Pset_WallCommon: { FireRating: 'REI 90', LoadBearing: true } },
    quantities: {},
  },
}

const COMPARISON = {
  comparison: {
    added: [{ globalId: 'g-new', ifcType: 'IfcDoor', name: 'T-14', storeyName: 'Erdgeschoss' }],
    removed: [],
    changed: [],
    counts: { added: 1, removed: 0, changed: 0 },
    unchangedCount: 99,
    totals: { base: 100, revision: 100 },
    truncated: false,
  },
}

function stubFetch(routes: {
  models: unknown
  query?: unknown
  profile?: unknown
}): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes('/query')) {
      return routes.query === undefined
        ? { ok: false, status: 404, json: async () => ({}) }
        : { ok: true, json: async () => routes.query }
    }
    if (url.includes('/bim/models')) return { ok: true, json: async () => routes.models }
    if (url.includes('/profile')) {
      return routes.profile === undefined
        ? { ok: false, status: 404, json: async () => ({}) }
        : { ok: true, json: async () => routes.profile }
    }
    return { ok: false, status: 404, json: async () => ({}) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function queriedBodies(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown>[] {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).includes('/query'))
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>)
}

function queriedOps(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).includes('/query'))
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)).op as string)
}

describe('IfcScheduleCard', () => {
  beforeEach(() => {
    stubFetch({ models: MODELS, query: SCHEDULE })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('carries the rooms its total could not see', async () => {
    render(
      <IfcScheduleCard
        title="Raumbuch"
        modelFile="haus-a_v2.ifc"
        storey={null}
        note={null}
        projectId="p1"
      />
    )
    expect(
      await screen.findByText('Rooms with no published area: 2 — not included in these totals.')
    ).toBeInTheDocument()
  })

  it('counts the rooms without an area on the storey it shows, not in the whole model', async () => {
    const [ground] = SCHEDULE.schedule.storeys
    const upper = { ...ground, storeyName: 'Obergeschoss', rooms: [], roomsWithoutArea: 0 }
    stubFetch({
      models: MODELS,
      query: { schedule: { ...SCHEDULE.schedule, storeys: [{ ...ground, roomsWithoutArea: 1 }, upper] } },
    })
    const card = (storey: string) => (
      <IfcScheduleCard title="Raumbuch" modelFile="haus-a_v2.ifc" storey={storey} note={null} projectId="p1" />
    )
    const { rerender } = render(card('Erdgeschoss'))
    expect(await screen.findByText(/Rooms with no published area: 1/)).toBeInTheDocument()

    rerender(card('Obergeschoss'))
    expect(screen.getByRole('rowheader', { name: 'Obergeschoss' })).toBeInTheDocument()
    expect(screen.queryByText(/with no published area/)).not.toBeInTheDocument()
  })

  it('says the model is missing rather than rendering an empty table', async () => {
    render(
      <IfcScheduleCard
        title="Raumbuch"
        modelFile="nicht-vorhanden.ifc"
        storey={null}
        note={null}
        projectId="p1"
      />
    )
    expect(
      await screen.findByText('The referenced model is not available in this project.')
    ).toBeInTheDocument()
  })

  it('says a name matched several models, rather than that none of them exist', async () => {
    render(
      <IfcScheduleCard
        title="Raumbuch"
        modelFile="haus-a"
        storey={null}
        note={null}
        projectId="p1"
      />
    )
    expect(
      await screen.findByText(
        'Several models in this project match that name, so this card cannot say which building it is about.'
      )
    ).toBeInTheDocument()
    expect(screen.queryByText(/not available in this project/)).not.toBeInTheDocument()
  })
})

describe('IfcElementCard', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('opens the model on that element, highlighted', async () => {
    stubFetch({ models: MODELS, query: ELEMENT })
    render(
      <IfcElementCard
        title="Außenwand"
        globalId="1kTvXnbbzCWw8lcMd1dR4o"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )
    const open = await screen.findByRole('link', { name: /Open model/ })
    await waitFor(() => expect(open.getAttribute('href') ?? '').toContain('storey=Erdgeschoss'))
    const href = open.getAttribute('href') ?? ''
    expect(href).toContain('element=1kTvXnbbzCWw8lcMd1dR4o')
    expect(href).toContain('hl=info%3A1kTvXnbbzCWw8lcMd1dR4o')
  })

  it('says an element is not in the model instead of showing a blank card', async () => {
    stubFetch({ models: MODELS, query: { element: null } })
    render(
      <IfcElementCard
        title="Außenwand"
        globalId="does-not-exist"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )
    expect(await screen.findByText('This element is not in the model.')).toBeInTheDocument()
  })
})

describe('IfcDiffCard', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('compares the two named revisions and counts what moved', async () => {
    const fetchMock = stubFetch({ models: MODELS, query: COMPARISON })
    render(
      <IfcDiffCard
        title="Änderungen zur Voreinreichung"
        baseModelFile="haus-a.ifc"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )
    expect(await screen.findByText('Added 1')).toBeInTheDocument()
    expect(screen.getByText('Unchanged 99')).toBeInTheDocument()
    await waitFor(() => expect(queriedOps(fetchMock)).toEqual(['compare']))
    const body = JSON.parse(
      String(
        (fetchMock.mock.calls.find(([url]) => String(url).includes('/query'))?.[1] as RequestInit)
          .body
      )
    ) as { baseModelId: string }
    expect(body.baseModelId).toBe('model-v1')
  })

  it('names what was added, not only how many', async () => {
    stubFetch({ models: MODELS, query: COMPARISON })
    render(
      <IfcDiffCard
        title="Änderungen"
        baseModelFile="haus-a.ifc"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )

    const added = await screen.findByRole('link', { name: /Door · T-14/ })
    expect(added.getAttribute('href')).toContain('element=g-new')
    expect(added.getAttribute('href')).toContain('model=haus-a_v2.ifc')
  })

  it('links a removed element into the revision that still has it', async () => {
    stubFetch({
      models: MODELS,
      query: {
        comparison: {
          added: [],
          removed: [
            { globalId: 'g-gone', ifcType: 'IfcWall', name: 'Innenwand OG', storeyName: 'OG' },
          ],
          changed: [],
          counts: { added: 0, removed: 1, changed: 0 },
          unchangedCount: 99,
          totals: { base: 100, revision: 99 },
          truncated: false,
        },
      },
    })
    render(
      <IfcDiffCard
        title="Änderungen"
        baseModelFile="haus-a.ifc"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )

    const removed = await screen.findByRole('link', { name: /Wall · Innenwand OG/ })
    expect(removed.getAttribute('href')).toContain('model=haus-a.ifc')
    expect(removed.getAttribute('href')).toContain('element=g-gone')
  })

  it('says how many rows it folded rather than dropping them silently', async () => {
    stubFetch({
      models: MODELS,
      query: {
        comparison: {
          added: Array.from({ length: 9 }, (_, i) => ({
            globalId: `g-${i}`,
            ifcType: 'IfcDoor',
            name: `T-${i}`,
            storeyName: null,
          })),
          removed: [],
          changed: [],
          counts: { added: 9, removed: 0, changed: 0 },
          unchangedCount: 99,
          totals: { base: 100, revision: 109 },
          truncated: false,
        },
      },
    })
    render(
      <IfcDiffCard
        title="Änderungen"
        baseModelFile="haus-a.ifc"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )

    expect(await screen.findByText('… 3 more elements')).toBeInTheDocument()
  })

  it('runs no comparison when the base revision is not in the project', async () => {
    const fetchMock = stubFetch({ models: MODELS, query: COMPARISON })
    render(
      <IfcDiffCard
        title="Änderungen"
        baseModelFile="gibt-es-nicht.ifc"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )
    await waitFor(() => expect(screen.getByText(/not available in this project/)).toBeInTheDocument())
    expect(queriedOps(fetchMock)).toEqual([])
  })

  it.each([
    ['extracting', /is still reading this model/],
    ['failed', /This model could not be read/],
  ])('says where the base revision stands while it is %s', async (status, text) => {
    const [revision, base] = MODELS.models
    stubFetch({ models: { models: [revision, { ...base, status }] }, query: COMPARISON })
    render(
      <IfcDiffCard
        title="Änderungen"
        baseModelFile="haus-a.ifc"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('refuses an ambiguous BASE revision instead of diffing against an arbitrary one', async () => {
    const fetchMock = stubFetch({ models: MODELS, query: COMPARISON })
    render(
      <IfcDiffCard
        title="Änderungen"
        baseModelFile="haus-a"
        modelFile="haus-a_v2.ifc"
        note={null}
        projectId="p1"
      />
    )
    await waitFor(() =>
      expect(screen.getByText(/Several models in this project match that name/)).toBeInTheDocument()
    )
    expect(queriedOps(fetchMock)).toEqual([])
  })
})

const ROOM_HEIGHTS = {
  ruleId: 'oib3-room-height',
  titleDe: 'Aufenthaltsräume: lichte Raumhöhe',
  read: 9,
  unread: 0,
  readings: [
    { reading: 'Lichte Raumhöhe 2,60 m', total: 9, elements: [{ globalId: 'g-r', name: 'Wohnen', storeyName: 'Erdgeschoss' }] },
  ],
  unknowns: [],
  truncated: false,
  missing: [],
}

const COMPLIANCE = {
  compliance: [
    {
      ruleId: 'oib2-fire-resistance-load-bearing',
      titleDe: 'Tragende Bauteile: Feuerwiderstand',
      read: 0,
      unread: 34,
      readings: [],
      unknowns: [],
      truncated: false,
      missing: [{ path: 'Pset_WallCommon.FireRating', elements: 34 }],
    },
    ROOM_HEIGHTS,
  ],
}

describe('IfcComplianceCard', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the values itself rather than trusting the card', async () => {
    const fetchMock = stubFetch({ models: MODELS, query: COMPLIANCE })
    render(
      <IfcComplianceCard
        title="Offene Anforderungen"
        modelFile="haus-a_v2.ifc"
        ruleIds={[]}
        note={null}
        projectId="p1"
      />
    )
    expect(await screen.findByText('Tragende Bauteile: Feuerwiderstand')).toBeInTheDocument()
    expect(screen.getByText(/missing on 34 elements/)).toBeInTheDocument()
    expect(screen.getByText('Lichte Raumhöhe 2,60 m · 9 elements · Erdgeschoss')).toBeInTheDocument()
    await waitFor(() => expect(queriedOps(fetchMock)).toEqual(['compliance']))
  })

  it('narrows to the requirements the answer is about', async () => {
    stubFetch({ models: MODELS, query: COMPLIANCE })
    render(
      <IfcComplianceCard
        title="Brandschutz"
        modelFile="haus-a_v2.ifc"
        ruleIds={['oib2-fire-resistance-load-bearing']}
        note={null}
        projectId="p1"
      />
    )
    expect(await screen.findByText('Tragende Bauteile: Feuerwiderstand')).toBeInTheDocument()
    expect(screen.queryByText('Aufenthaltsräume: lichte Raumhöhe')).not.toBeInTheDocument()
  })

  it('reports a rule id that does not resolve instead of quietly dropping it', async () => {
    stubFetch({ models: MODELS, query: COMPLIANCE })
    render(
      <IfcComplianceCard
        title="Brandschutz"
        modelFile="haus-a_v2.ifc"
        ruleIds={['oib2-fire-resistance-load-bearing', 'oib9-erfunden']}
        note={null}
        projectId="p1"
      />
    )
    expect(
      await screen.findByText('One of the requested rule ids is not in the catalogue.')
    ).toBeInTheDocument()
  })

  it('always carries the orientation disclaimer', async () => {
    stubFetch({ models: MODELS, query: COMPLIANCE })
    render(
      <IfcComplianceCard
        title="Anforderungen"
        modelFile="haus-a_v2.ifc"
        ruleIds={[]}
        note={null}
        projectId="p1"
      />
    )
    expect(await screen.findByText(/neither a verdict nor a proof of compliance/)).toBeInTheDocument()
  })

  it('offers the missing values as a BCF download', async () => {
    stubFetch({ models: MODELS, query: COMPLIANCE })
    render(
      <IfcComplianceCard
        title="Anforderungen"
        modelFile="haus-a_v2.ifc"
        ruleIds={[]}
        note={null}
        projectId="p1"
      />
    )

    const download = await screen.findByRole('link', { name: /as BCF/ })
    expect(download).toHaveAttribute(
      'href',
      '/api/projects/p1/bim/checks/export?modelId=model-v2'
    )
    expect(download).toHaveAttribute('download')
  })

  it('offers no download when nothing is missing', async () => {
    stubFetch({ models: MODELS, query: { compliance: [ROOM_HEIGHTS] } })
    render(
      <IfcComplianceCard
        title="Anforderungen"
        modelFile="haus-a_v2.ifc"
        ruleIds={[]}
        note={null}
        projectId="p1"
      />
    )

    await screen.findByText('Aufenthaltsräume: lichte Raumhöhe')
    expect(screen.queryByRole('link', { name: /as BCF/ })).not.toBeInTheDocument()
  })
})
