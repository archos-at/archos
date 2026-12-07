/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const isOwner = { value: false }

vi.mock('@/lib/auth/session', () => ({
  getUserSession: vi.fn().mockResolvedValue({ userId: 'user_1', organizationId: 'org_1' }),
}))

vi.mock('@/lib/authz/platform', () => {
  class PlatformAccessDeniedError extends Error {
    readonly status = 403
  }
  return {
    PlatformAccessDeniedError,
    requirePlatformPermission: vi.fn().mockImplementation(async () => {
      if (!isOwner.value) {
        throw new PlatformAccessDeniedError()
      }
    }),
  }
})

const catalog = {
  cards: [
    {
      type: 'requirement_checklist',
      model: 'RequirementChecklistCard',
      summary: 'Several pass/fail criteria for one question.',
      emittedBy: 'agent',
      interaction: 'presentational',
      fields: [
        {
          name: 'title',
          type: 'string',
          required: true,
          description: '',
          constraints: ['non-empty'],
        },
        {
          name: 'items',
          type: '[ChecklistItem]',
          required: true,
          description: '',
          constraints: [],
        },
      ],
      example: null,
    },
  ],
  buildingBlocks: {
    ChecklistItem: [
      { name: 'label', type: 'string', required: true, description: '', constraints: [] },
    ],
  },
  cardCount: 1,
  featureRequest: {
    repository: 'https://github.com/GRID-check/grid-oib-agent',
    url: 'https://github.com/GRID-check/grid-oib-agent/issues/new?template=02-enhancement.yml&title=%5BFeature%5D%3A+',
    label: 'Missing a card, or a value on one? Open a feature request.',
  },
}

vi.mock('@/lib/platform/card-catalog', () => ({
  getCardCatalog: vi.fn().mockImplementation(async () => catalog),
}))

import { GET } from './route'
import { getCardCatalog } from '@/lib/platform/card-catalog'

const request = (): Request => new Request('http://localhost/api/platform/cards')

describe('GET /api/platform/cards', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isOwner.value = false
  })

  it('rejects non-owners with 403', async () => {
    expect((await GET(request())).status).toBe(403)
    expect(getCardCatalog).not.toHaveBeenCalled()
  })
})
