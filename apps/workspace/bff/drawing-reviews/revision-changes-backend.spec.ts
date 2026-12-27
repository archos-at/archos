// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend.test' }))
vi.mock('@/lib/internal-auth', () => ({ internalServiceHeaders: () => ({ 'x-internal-service-token': 'token' }) }))

import { MAX_CHANGES_PER_PAGE } from '@/lib/db/schema/revision-changes'
import { askedMarkOf, enginePageSchema, revisionChangesOf, SLICE_PAGES, type PickedPage } from './revision-changes-backend'

const change = {
  found_at: 0,
  kind: 'changed',
  newer_box: { x: 0.2, y: 0.3, w: 0.01, h: 0.01 },
  older_box: { x: 0.2, y: 0.3, w: 0.01, h: 0.01 },
  figures: [{ kind: 'changed', before: '0,80', after: '0,90' }],
  lines: null,
  guard: 'dimension',
  area: 'Bad',
  move: null,
  markup: null,
  ink_before: [[2000, 3000, 2100, 3000]],
}

const page = (newer: number) => ({
  older_page: newer,
  newer_page: newer,
  paired_by: 'number',
  state: 'aligned',
  reasons: [],
  alignment: {
    by: 'texts',
    matrix: [1, 0, 0, 1, 0, 0],
    anchors: 9,
    grid: ['1', 'A'],
    max_deviation_mm: 0.3,
    detects_from_mm: 1,
    scale: 100,
    title_block_excluded: true,
    not_compared: ['line_weight', 'colour', 'images'],
  },
  changes: [change, { found_at: 1, kind: 'changed' }],
  declared: { box: { x: 0.8, y: 0.85, w: 0.2, h: 0.15 }, index: { before: 'C', after: 'D' }, lines: ['D 2026-12-10 Tür 1.07 verbreitert'] },
  answers: [{ id: 'ann-11', state: 'no_change_here', placed: { page: newer, x: 0.1, y: 0.1, w: 0.02, h: 0.02 } }],
  more: 0,
})

const slice = (pairs: number, pages: number[]) =>
  new Response(JSON.stringify({ engine: 1, pairs, came: [{ page: 30, number: 'A-130' }], went: [], pages: pages.map(page), unreadable: false }), {
    status: 200,
  })

const input = {
  organizationId: 'org-1',
  older: new Blob(['%PDF-older']),
  newer: new Blob(['%PDF-newer']),
  marks: [{ id: 'ann-11', page: 1, x: 0.1, y: 0.1, w: 0, h: 0, text: 'flip swing' }],
  picked: [{ page: 1, older: [[0.1, 0.1], [0.9, 0.8]], newer: [[0.1, 0.1], [0.9, 0.8]] }] as PickedPage[],
}

afterEach(() => vi.unstubAllGlobals())

describe('enginePageSchema', () => {
  it('keeps a page whose changes all parse, with its declared block and its answers', () => {
    const parsed = enginePageSchema.parse({ ...page(1), changes: [change] })
    expect(parsed.state).toBe('aligned')
    expect(parsed.changes).toHaveLength(1)
    expect(parsed.declared?.index).toEqual({ before: 'C', after: 'D' })
    expect(parsed.answers[0].state).toBe('no_change_here')
  })

  it('fails a page listing more changes than a page holds, rather than keeping some of them', () => {
    const many = Array.from({ length: MAX_CHANGES_PER_PAGE + 1 }, (_, found_at) => ({ ...change, found_at }))
    expect(enginePageSchema.parse({ ...page(1), changes: many })).toMatchObject({ state: 'failed', changes: [] })
  })

  it('fails a page with a change placed past the engine’s places as unreadable, since a change kept from an Anmerkung holds those', () => {
    const past = { ...change, found_at: MAX_CHANGES_PER_PAGE }
    expect(enginePageSchema.parse({ ...page(1), changes: [past] })).toMatchObject({ state: 'failed', reasons: [{ reason: 'unreadable' }], changes: [] })
  })

  it('fails a page with a change it cannot read as unreadable and lists nothing from it', () => {
    const parsed = enginePageSchema.parse(page(1))
    expect(parsed).toMatchObject({ state: 'failed', reasons: [{ reason: 'unreadable' }], changes: [], answers: [], declared: null })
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

describe('revisionChangesOf', () => {
  it('asks for every slice of twelve sheet pairs, sending both PDFs, the open marks and the picked points each time', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const start = JSON.parse(String((init.body as FormData).get('body'))).start as number
      return start === 0 ? slice(14, Array.from({ length: SLICE_PAGES }, (_, i) => i + 1)) : slice(14, [13, 14])
    })
    vi.stubGlobal('fetch', fetchMock)

    const compared = await revisionChangesOf(input)

    expect(compared.pages.map((one) => one.newer_page)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1))
    expect(compared.came).toEqual([{ page: 30, number: 'A-130' }])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://backend.test/v1/revision-changes')
    expect(init.headers).toMatchObject({ 'x-internal-service-token': 'token', 'x-organization-id': 'org-1' })
    expect((init.body as FormData).get('older')).toBeInstanceOf(Blob)
    expect(JSON.parse(String((init.body as FormData).get('body')))).toEqual({
      marks: [{ id: 'ann-11', page: 1, x: 0.1, y: 0.1, w: 0, h: 0, text: 'flip swing' }],
      picked: [{ page: 1, older: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.8 }], newer: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.8 }] }],
      start: 0,
      count: SLICE_PAGES,
    })
  })

  it('fails loudly when the comparison refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 504 })))
    await expect(revisionChangesOf({ ...input, marks: [], picked: [] })).rejects.toThrow('504')
  })
})
