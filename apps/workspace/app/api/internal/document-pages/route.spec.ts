/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn() }))
vi.mock('@/lib/sheets/service', () => ({ storePageMap: vi.fn(), readDocumentSheets: vi.fn() }))

import { readDocumentSheets, storePageMap } from '@/lib/sheets/service'
import { GET, POST } from './route'

const DOC_ID = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'

const floorPlan = {
  page: 1,
  kind: 'drawing',
  view: 'floor_plan',
  storey: 'ground',
  titleBlock: { x: 0.74, y: 0.73, w: 0.25, h: 0.24 },
  drawingNumber: 'EP-03',
  revisionIndex: 'C',
  scale: '1:100',
  sources: {
    kind: { source: 'decision', p: 0.97 },
    view: { source: 'decision', p: 0.93 },
    titleBlock: { source: 'decision', p: 0.9 },
    drawingNumber: { source: 'title_block_text' },
    revisionIndex: { source: 'title_block_text' },
    scale: { source: 'title_block_text' },
    storey: { source: 'title_block_text' },
  },
}

const body = (overrides: Record<string, unknown> = {}) => ({
  organizationId: 'org_1',
  documentId: DOC_ID,
  collection: 'proj_1',
  model: 'typesafe/jev-1.14',
  pages: [floorPlan],
  ...overrides,
})

const request = (payload: unknown, token: string | null = 'test-token') =>
  new Request('http://localhost/api/internal/document-pages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-internal-token': token } : {}) },
    body: JSON.stringify(payload),
  })

describe('POST /api/internal/document-pages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(storePageMap).mockResolvedValue({ stored: true, pages: 1 })
  })

  it('refuses a caller without the internal token', async () => {
    expect((await POST(request(body(), null))).status).toBe(403)
    expect(storePageMap).not.toHaveBeenCalled()
  })

  it('passes a page map through and answers what the service says', async () => {
    const response = await POST(request(body()))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ stored: true, pages: 1 })
    expect(storePageMap).toHaveBeenCalledWith(body())
  })

  it('takes an empty map, which clears what an earlier reading stored', async () => {
    expect((await POST(request(body({ model: '', pages: [] })))).status).toBe(200)
    expect(storePageMap).toHaveBeenCalledWith(body({ model: '', pages: [] }))
  })

  it.each([
    ['a view on a page that is no drawing', { ...floorPlan, kind: 'text' }],
    ['a title block off the page', { ...floorPlan, titleBlock: { x: 0.9, y: 0.9, w: 0.2, h: 0.05 } }],
    ['a value source nobody writes', { ...floorPlan, sources: { kind: { source: 'guess' } } }],
    ['a kind outside the vocabulary', { ...floorPlan, kind: 'cad', view: null }],
  ])('refuses %s', async (_name, page) => {
    expect((await POST(request(body({ pages: [page] })))).status).toBe(400)
    expect(storePageMap).not.toHaveBeenCalled()
  })

  it('refuses the same page twice and pages without the model that read them', async () => {
    expect((await POST(request(body({ pages: [floorPlan, floorPlan] })))).status).toBe(400)
    expect((await POST(request(body({ model: '' })))).status).toBe(400)
  })

  it('takes a storey only as a language-neutral code, never as the printed short form', async () => {
    for (const storey of ['ground', 'upper_12', 'lower_2', 'attic', null]) {
      expect((await POST(request(body({ pages: [{ ...floorPlan, storey }] })))).status).toBe(200)
    }
    for (const storey of ['EG', '1. OG', 'upper_0', 'Ground floor']) {
      expect((await POST(request(body({ pages: [{ ...floorPlan, storey }] })))).status).toBe(400)
    }
  })
})

describe('GET /api/internal/document-pages', () => {
  const sheetsOf = (query: string, token: string | null = 'test-token') =>
    GET(
      new Request(`http://localhost/api/internal/document-pages?${query}`, {
        headers: token ? { 'x-internal-token': token } : {},
      })
    )

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('INTERNAL_API_TOKEN', 'test-token')
    vi.stubEnv('APP_ENV', 'development')
    vi.mocked(readDocumentSheets).mockResolvedValue({
      sheets: [{ page: 1, kind: 'drawing', drawingNumber: 'EP-03', revisionIndex: 'C', scale: '1:100' }],
    })
  })

  it('answers the sheets of one document of the organization, as the sheet index reads them', async () => {
    const response = await sheetsOf(`organizationId=org_1&documentId=${DOC_ID}`)

    expect(response.status).toBe(200)
    expect((await response.json()).sheets[0].scale).toBe('1:100')
    expect(readDocumentSheets).toHaveBeenCalledWith({ organizationId: 'org_1', documentId: DOC_ID })
  })

  it('refuses a caller without the internal token and a query without its organization', async () => {
    expect((await sheetsOf(`organizationId=org_1&documentId=${DOC_ID}`, null)).status).toBe(403)
    expect((await sheetsOf(`documentId=${DOC_ID}`)).status).toBe(400)
    expect(readDocumentSheets).not.toHaveBeenCalled()
  })
})
