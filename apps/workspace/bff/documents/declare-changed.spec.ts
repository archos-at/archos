/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('./declare-repository', () => ({
  listDocumentIdsUnderPaths: vi.fn(async () => []),
  listShelfDocumentIds: vi.fn(async () => []),
  listOrganizationDocumentIds: vi.fn(async () => []),
}))

import { declareDocuments } from '@/lib/files/declaration'
import {
  DECLARED_AT_ONCE,
  declareAll,
  declareOrganization,
  declareOrLeaveToReconcile,
  declareShelf,
  declareUnderFolders,
} from './declare-changed'
import { listDocumentIdsUnderPaths, listOrganizationDocumentIds, listShelfDocumentIds } from './declare-repository'
import { OFFICE_SHELF, projectShelf } from './shelf'

const ids = (count: number) => Array.from({ length: count }, (_, at) => `doc-${at}`)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(declareDocuments).mockReset().mockResolvedValue([])
  vi.mocked(listDocumentIdsUnderPaths).mockReset().mockResolvedValue([])
  vi.mocked(listShelfDocumentIds).mockReset().mockResolvedValue([])
  vi.mocked(listOrganizationDocumentIds).mockReset().mockResolvedValue([])
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('declareAll', () => {
  it('declares every document, at most DECLARED_AT_ONCE in one call', async () => {
    await declareAll('org-1', ids(DECLARED_AT_ONCE + 2))

    const sent = vi.mocked(declareDocuments).mock.calls.map(([organizationId, documentIds]) => [organizationId, documentIds.length])
    expect(sent).toEqual([
      ['org-1', DECLARED_AT_ONCE],
      ['org-1', 2],
    ])
  })

  it('asks the service nothing for no document', async () => {
    await declareAll('org-1', [])

    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('stops at the slice the service refused', async () => {
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))

    await expect(declareAll('org-1', ids(DECLARED_AT_ONCE + 2))).rejects.toThrow('files: 503')
    expect(declareDocuments).toHaveBeenCalledTimes(1)
  })
})

describe('declareOrLeaveToReconcile', () => {
  it('says the service was told', async () => {
    expect(await declareOrLeaveToReconcile('org-1', ['doc-1'], 'rename')).toBe(true)
  })

  it('says the service was not told, without failing the change the rows already hold', async () => {
    vi.mocked(declareDocuments).mockRejectedValue(new Error('files: 503'))

    expect(await declareOrLeaveToReconcile('org-1', ['doc-1'], 'rename')).toBe(false)
  })
})

describe('declareUnderFolders', () => {
  it('declares every document under the paths, a page at a time, until a page is short', async () => {
    vi.mocked(listDocumentIdsUnderPaths).mockResolvedValueOnce(ids(DECLARED_AT_ONCE)).mockResolvedValueOnce(['doc-last'])

    expect(await declareUnderFolders(OFFICE_SHELF, 'org-1', ['Normen'], 'folder rename')).toBe(true)

    expect(vi.mocked(listDocumentIdsUnderPaths).mock.calls.map((call) => call.slice(2))).toEqual([
      [['Normen'], null, DECLARED_AT_ONCE],
      [['Normen'], `doc-${DECLARED_AT_ONCE - 1}`, DECLARED_AT_ONCE],
    ])
    expect(vi.mocked(declareDocuments).mock.calls.map(([organizationId, documentIds]) => [organizationId, documentIds.length])).toEqual([
      ['org-1', DECLARED_AT_ONCE],
      ['org-1', 1],
    ])
  })

  it('asks the service nothing for folders that hold no document', async () => {
    expect(await declareUnderFolders(OFFICE_SHELF, 'org-1', ['Normen'], 'folder rename')).toBe(true)

    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('says the service was not told, without failing the rename the rows already hold', async () => {
    vi.mocked(listDocumentIdsUnderPaths).mockResolvedValueOnce(['doc-1'])
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))

    expect(await declareUnderFolders(OFFICE_SHELF, 'org-1', ['Normen'], 'folder rename')).toBe(false)
  })
})

describe('declareShelf', () => {
  it('declares every document of the shelf, a page at a time', async () => {
    vi.mocked(listShelfDocumentIds).mockResolvedValueOnce(ids(DECLARED_AT_ONCE)).mockResolvedValueOnce(['doc-last'])

    expect(await declareShelf(projectShelf('p1'), 'org-1', 'project facts')).toBe(true)

    expect(vi.mocked(listShelfDocumentIds).mock.calls.map((call) => call.slice(2))).toEqual([
      [null, DECLARED_AT_ONCE],
      [`doc-${DECLARED_AT_ONCE - 1}`, DECLARED_AT_ONCE],
    ])
    expect(vi.mocked(declareDocuments).mock.calls.map(([, documentIds]) => documentIds.length)).toEqual([DECLARED_AT_ONCE, 1])
  })

  it('says the service was not told, without failing the change the rows already hold', async () => {
    vi.mocked(listShelfDocumentIds).mockResolvedValueOnce(['doc-1'])
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))

    expect(await declareShelf(projectShelf('p1'), 'org-1', 'project facts')).toBe(false)
  })
})

describe('declareOrganization', () => {
  it('declares every document the organisation keeps and says how many', async () => {
    vi.mocked(listOrganizationDocumentIds).mockResolvedValueOnce(ids(DECLARED_AT_ONCE)).mockResolvedValueOnce(ids(3))

    expect(await declareOrganization('org-1')).toBe(DECLARED_AT_ONCE + 3)
    expect(vi.mocked(declareDocuments).mock.calls.map(([organizationId, documentIds]) => [organizationId, documentIds.length])).toEqual([
      ['org-1', DECLARED_AT_ONCE],
      ['org-1', 3],
    ])
  })

  it('fails loudly, so the scheduled reconcile counts the organisation as not reconciled', async () => {
    vi.mocked(listOrganizationDocumentIds).mockResolvedValueOnce(['doc-1'])
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))

    await expect(declareOrganization('org-1')).rejects.toThrow('files: 503')
  })
})
