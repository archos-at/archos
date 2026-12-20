import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { rendererSettled } from '@/features/a2ui/A2uiCard'
import { PlatformCards } from './platform-cards'

function jsonResponse(body: unknown, ok = true, statusCode = 200) {
  return { ok, status: statusCode, json: async () => body } as Response
}

const fetchMock = vi.fn()

const FEATURE_REQUEST = {
  repository: 'https://github.com/GRID-check/grid-oib-agent',
  url: 'https://github.com/GRID-check/grid-oib-agent/issues/new?template=02-enhancement.yml',
  label: 'Missing a card, or a value on one? Open a feature request.',
}

const catalog = {
  cardCount: 3,
  buildingBlocks: {},
  featureRequest: FEATURE_REQUEST,
  cards: [
    {
      type: 'stair_diagram',
      model: 'StairDiagramCard',
      summary: 'A staircase drawn to scale with step-geometry checks.',
      emittedBy: 'agent',
      interaction: 'presentational',
      fields: [
        {
          name: 'riser_height',
          type: 'DimensionCheck',
          required: true,
          description: 'Provided vs required Steigung',
          constraints: [],
        },
        {
          name: 'comfort_note',
          type: 'string',
          required: false,
          description: 'The comfort rule',
          constraints: [],
        },
      ],
    },
    {
      type: 'memory_proposal',
      model: 'MemoryProposalCard',
      summary: 'A proposal to save a finding to long-term memory.',
      emittedBy: 'system',
      interaction: 'interactive',
      fields: [],
    },
    {
      type: 'ifc_viewer',
      model: 'IfcViewerCard',
      summary: 'The project model in 3D with findings highlighted.',
      emittedBy: 'agent',
      interaction: 'presentational',
      fields: [],
    },
  ],
}

beforeAll(rendererSettled)

describe('PlatformCards', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(jsonResponse(catalog))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('a backend outage says so and offers a retry, rather than an empty gallery', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'nope' }, false, 502))
    render(<PlatformCards />)

    expect(await screen.findByText(/could not load the card catalog/i)).toBeInTheDocument()
    expect(screen.queryByTestId('platform-card-stair_diagram')).not.toBeInTheDocument()

    fetchMock.mockResolvedValueOnce(jsonResponse(catalog))
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByTestId('platform-card-stair_diagram')).toBeInTheDocument()
  })

  test('an empty catalog is an empty state with somewhere to ask, not a blank card', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...catalog, cards: [], cardCount: 0 }))
    render(<PlatformCards />)

    expect(await screen.findByText('No card types')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /request a card/i }).length).toBeGreaterThan(0)
  })
})
