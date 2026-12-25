// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({
  listShelfCollections: vi.fn(async () => ['quick', 'slow']),
  listDocumentPlacements: vi.fn(async () => [at(OLD, 'a.pdf', 'plans', 'quick'), at(NEW, 'b.pdf', 'plans', 'quick')]),
}))
vi.mock('./revision-link-names', () => ({
  readReplacements: vi.fn((name: string) => (name === 'slow' ? new Promise(() => {}) : Promise.resolve([{ older: OLD, newer: NEW }]))),
}))

import { LINKS_WAIT_MS, olderDocumentIds, replacedInTheirFolder } from './older-documents'
import { projectShelf } from './shelf'

const OLD = '00000000-0000-4000-8000-00000000000a'
const NEW = '00000000-0000-4000-8000-00000000000b'
const at = (id: string, filename: string, folderId: string | null, collectionName = 'c') => ({ id, filename, folderId, collectionName })

describe('versions the file list hides', () => {
  it('is an older one whose replacement lies in the same folder, named by id or by file name', () => {
    const together = [at(OLD, 'EP-03_A.pdf', 'plans'), at(NEW, 'EP-03_B.pdf', 'plans')]
    expect(replacedInTheirFolder([{ older: OLD, newer: NEW }], together)).toEqual([OLD])
    expect(replacedInTheirFolder([{ older: 'EP-03_A.pdf', newer: 'EP-03_B.pdf' }], together)).toEqual([OLD])
  })

  it('counts an older one whose replacement lies elsewhere, is gone or may not be seen', () => {
    const replacement = [{ older: OLD, newer: NEW }]
    expect(replacedInTheirFolder(replacement, [at(OLD, 'a.pdf', 'plans'), at(NEW, 'b.pdf', null)])).toEqual([])
    expect(replacedInTheirFolder(replacement, [at(OLD, 'a.pdf', 'plans')])).toEqual([])
  })
})

describe('a count while the document service does not answer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('waits no longer than its limit, then counts every version of what it could not ask about', async () => {
    const found = vi.fn()
    void olderDocumentIds(projectShelf('p1'), 'org', {} as never).then(found)
    await vi.advanceTimersByTimeAsync(LINKS_WAIT_MS - 1)
    expect(found).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(found).toHaveBeenCalledWith([OLD])
  })
})
