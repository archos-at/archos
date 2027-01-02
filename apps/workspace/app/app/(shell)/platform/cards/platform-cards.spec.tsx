import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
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
      type: 'formula',
      model: 'FormulaCard',
      summary: 'A number worked out by a named rule.',
      emittedBy: 'agent',
      interaction: 'presentational',
      fields: [
        {
          name: 'formula',
          type: 'StairStepRuleFormula',
          required: true,
          description: 'The rule and its inputs',
          constraints: [],
        },
        {
          name: 'note',
          type: 'string',
          required: false,
          description: 'What to keep in mind',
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
    expect(screen.queryByTestId('platform-card-formula')).not.toBeInTheDocument()

    fetchMock.mockResolvedValueOnce(jsonResponse(catalog))
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByTestId('platform-card-formula')).toBeInTheDocument()
  })

  test('an empty catalog is an empty state with somewhere to ask, not a blank card', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...catalog, cards: [], cardCount: 0 }))
    render(<PlatformCards />)

    expect(await screen.findByText('No card types')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /request a card/i }).length).toBeGreaterThan(0)
  })
})
