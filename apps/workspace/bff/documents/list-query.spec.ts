/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { BadRequestError } from '@/lib/api/errors'
import { encodeDocumentLevelCursor, encodeDocumentListCursor } from './list-cursor'
import {
  DOCUMENT_LEVEL_PAGE_SIZE,
  clampLevelLimit,
  documentListFilterSchema,
  documentListOptions,
} from './list-query'

const ID = '00000000-0000-4000-8000-000000000001'
const FOLDER = '00000000-0000-4000-8000-0000000000f1'
const parse = (query: Record<string, string>) => documentListOptions(documentListFilterSchema.parse(query))

describe('documentListOptions — a request without level parameters', () => {
  it('is a bounded page of the whole shelf, newest first', () => {
    expect(parse({})).toEqual({
      authoredBy: undefined,
      includeArchived: false,
      level: { folderId: undefined, sort: 'added', dir: 'desc', limit: DOCUMENT_LEVEL_PAGE_SIZE },
    })
  })

  it('takes the day the office resolved, and refuses one that is no day', () => {
    const since = { day: '2026-10-01', timeZone: 'Europe/Vienna' }
    expect(documentListOptions(documentListFilterSchema.parse({ since: '-7d' }), since).level).toMatchObject({ since })
    for (const no of ['yesterday', '2026-13-01', '7d', '01.10.2026']) expect(documentListFilterSchema.safeParse({ since: no }).success, no).toBe(false)
  })

  it('refuses a cursor of the retired shelf drain rather than restarting at the first page', () => {
    const cursor = encodeDocumentListCursor({ createdAt: '2026-01-01T00:00:00.123456', id: ID })
    expect(() => parse({ cursor })).toThrow(BadRequestError)
  })
})

describe('documentListOptions — a level read', () => {
  it('starts on any level parameter, newest first, a hundred a page', () => {
    expect(parse({ folderId: 'root' }).level).toEqual({
      folderId: null,
      sort: 'added',
      dir: 'desc',
      limit: DOCUMENT_LEVEL_PAGE_SIZE,
    })
    expect(parse({ folderId: FOLDER }).level?.folderId).toBe(FOLDER)
  })

  it('reads the whole shelf when a search names no folder', () => {
    expect(parse({ q: '  Grundriss ' }).level).toMatchObject({ folderId: undefined, q: 'Grundriss' })
  })

  it('reads a folder with its subfolders when asked, and the whole shelf for the root with its subfolders', () => {
    expect(parse({ folderId: FOLDER, subtree: 'true', q: 'Plan' }).level).toMatchObject({ folderId: FOLDER, subtree: true, q: 'Plan' })
    expect(parse({ folderId: FOLDER }).level).not.toHaveProperty('subtree')
    const root = parse({ folderId: 'root', subtree: 'true' }).level
    expect(root.folderId).toBeUndefined()
    expect(root).not.toHaveProperty('subtree')
  })

  it('sorts names forwards and everything else newest or biggest first, unless told', () => {
    expect(parse({ sort: 'name' }).level).toMatchObject({ sort: 'name', dir: 'asc' })
    expect(parse({ sort: 'size' }).level).toMatchObject({ sort: 'size', dir: 'desc' })
    expect(parse({ sort: 'added', dir: 'asc' }).level).toMatchObject({ sort: 'added', dir: 'asc' })
  })

  it('takes read-state families, each once', () => {
    expect(parse({ folderId: 'root', state: 'failed,reading,failed' }).level?.states).toEqual(['failed', 'reading'])
  })

  it('takes a cursor of its own order', () => {
    const cursor = { sort: 'name', dir: 'asc', value: 'plan.pdf', id: ID } as const
    expect(parse({ sort: 'name', cursor: encodeDocumentLevelCursor(cursor) }).level?.cursor).toEqual(cursor)
  })

  it('refuses a cursor read under another order or direction', () => {
    const cursor = encodeDocumentLevelCursor({ sort: 'name', dir: 'asc', value: 'plan.pdf', id: ID })
    expect(() => parse({ sort: 'size', cursor })).toThrow(BadRequestError)
    expect(() => parse({ sort: 'name', dir: 'desc', cursor })).toThrow(BadRequestError)
  })

  it('refuses a drain cursor on a level read', () => {
    const cursor = encodeDocumentListCursor({ createdAt: '2026-01-01T00:00:00.123456', id: ID })
    expect(() => parse({ folderId: 'root', cursor })).toThrow(BadRequestError)
  })
})

describe('clampLevelLimit', () => {
  it.each([
    [undefined, DOCUMENT_LEVEL_PAGE_SIZE],
    [0, 1],
    [-20, 1],
    [1, 1],
    [250, 250],
    [500, 500],
    [10_000, 500],
  ])('clamps %s to %s', (limit, expected) => {
    expect(clampLevelLimit(limit)).toBe(expected)
  })
})
