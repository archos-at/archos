import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend.test' }))
vi.mock('@/lib/internal-auth', () => ({ internalServiceHeaders: () => ({ 'x-internal-service-token': 'token' }) }))

import { askedMarkOf, backendPageSchema, revisionItemsOf } from './revision-items-backend'

const page = {
  page: 1,
  state: 'aligned',
  reasons: [],
  alignment: {
    by: 'texts',
    matrix: [1, 0, 0, 1, 0, 0],
    anchors: 9,
    grid: ['1', '7', 'A', 'D'],
    max_deviation_mm: 0.3,
    detects_from_mm: 1,
    scale: 100,
    title_block_excluded: true,
    not_compared: ['line_weight', 'colour', 'images'],
  },
  differences: 3,
  more: 0,
  changes: [
    {
      page: 1,
      x: 0.2,
      y: 0.3,
      w: 0.05,
      h: 0.04,
      label: 'lines changed',
      before_box: { x: 0.2, y: 0.3, w: 0.05, h: 0.04 },
      change: { figures: [], more_figures: 0, lines: 'changed', markup: null },
      area: 'Unit 4',
      guard: null,
      move: null,
    },
    { page: 1, x: 3 },
  ],
  answers: [{ id: 'ann-11', state: 'no_change_here', placed: { page: 1, x: 0.1, y: 0.1, w: 0.02, h: 0.02 } }],
}

afterEach(() => vi.unstubAllGlobals())

describe('backendPageSchema', () => {
  it('drops a change it cannot place and keeps the page', () => {
    const parsed = backendPageSchema.parse(page)
    expect(parsed.changes).toHaveLength(1)
    expect(parsed.answers[0].state).toBe('no_change_here')
  })
})

describe('askedMarkOf', () => {
  it('is the mark inside the page, with its title before its words', () => {
    expect(askedMarkOf({ id: 'a', page: 2, x: 1.2, y: -0.1, w: null, h: 0.1, title: 'Entrance doors', body: 'add EI2 30-C' })).toEqual({
      id: 'a',
      page: 2,
      x: 1,
      y: 0,
      w: 0,
      h: 0.1,
      text: 'Entrance doors: add EI2 30-C',
    })
  })
})

describe('revisionItemsOf', () => {
  it('sends both PDFs and the open marks to the comparison as one form, with the service token', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ pages: [page] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const pages = await revisionItemsOf({
      organizationId: 'org-1',
      older: new Blob(['%PDF-older']),
      newer: new Blob(['%PDF-newer']),
      marks: [{ id: 'ann-11', page: 1, x: 0.1, y: 0.1, w: 0, h: 0, text: 'flip swing' }],
      picked: [{ page: 1, older: [[0.1, 0.1], [0.9, 0.8]], newer: [[0.1, 0.1], [0.9, 0.8]] }],
    })

    expect(pages).toHaveLength(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://backend.test/v1/revision-items')
    expect(init.headers).toMatchObject({ 'x-internal-service-token': 'token', 'x-organization-id': 'org-1' })
    const form = init.body as FormData
    expect(form.get('older')).toBeInstanceOf(Blob)
    expect(JSON.parse(String(form.get('body')))).toEqual({
      marks: [{ id: 'ann-11', page: 1, x: 0.1, y: 0.1, w: 0, h: 0, text: 'flip swing' }],
      picked: [{ page: 1, older: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.8 }], newer: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.8 }] }],
    })
  })

  it('fails loudly when the comparison refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 504 })))
    await expect(
      revisionItemsOf({ organizationId: 'org-1', older: new Blob([]), newer: new Blob([]), marks: [], picked: [] })
    ).rejects.toThrow('504')
  })
})
