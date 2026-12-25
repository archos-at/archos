import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getAccessibleDocument } from '@/lib/documents/access'
import { licensedCopiesForAgent } from '@/lib/base-knowledge/door-guard'
import { files } from '@/lib/files/client'
import { checkPassages } from './service'

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ licensedCopiesForAgent: vi.fn(async () => new Set<string>()) }))
vi.mock('@/lib/files/client', () => ({ files: { page: vi.fn(), pages: vi.fn(), pageWords: vi.fn() } }))

const session = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession
const DOC = '5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
const QUOTE = 'mindestens 1,20 m'
const page = (number: number, text: string) => ({ number, text, width: 600, height: 800 })
const check = async (quote: object = {}) => {
  const { answer } = await checkPassages(session, { quotes: [{ documentId: DOC, quote: QUOTE, ...quote }] })
  return answer.sources[0]
}

beforeEach(() => {
  vi.mocked(getAccessibleDocument).mockReset().mockResolvedValue({ id: DOC, organizationId: 'org_1', projectId: 'p-1', fileId: 'f-1', filename: 'Brandschutz.pdf', scope: 'project' } as never)
  vi.mocked(licensedCopiesForAgent).mockResolvedValue(new Set())
  vi.mocked(files.pages).mockReset().mockResolvedValue([page(1, 'Deckblatt'), page(3, 'Laufbreite mindestens 1,20 m')])
  vi.mocked(files.page).mockReset().mockImplementation(async (_org, _id, number) => page(number, number === 3 ? 'Laufbreite mindestens 1,20 m' : 'Deckblatt'))
  vi.mocked(files.pageWords).mockReset().mockResolvedValue({ width: 600, height: 800, unit: 1, printed: 1, widened: false, words: [{ text: 'mindestens 1,20 m', x: 300, y: 400, size: 10, turn: 0 }] })
})

describe('checkPassages', () => {
  it('finds the page a quote stands on, and where on it', async () => {
    const source = await check()
    expect(source).toMatchObject({ numbers: [1], name: 'Brandschutz.pdf', verdict: 'verbatim', page: 3 })
    expect(source?.regions).toHaveLength(1)
    expect(source?.url).toContain(DOC)
  })

  it.each([
    [{ projectId: 'p-1' }, '/app/projects/p-1/files?doc='],
    [{ projectId: null, scope: 'personal', collectionName: 'personal_org_1__user_1' }, '/app/personal-shelf?doc='],
    [{ projectId: null, scope: 'office_shelf', collectionName: 'archiv_org_1' }, '/app/office-shelf?doc='],
  ])('opens the document where it lies (%j)', async (place, path) => {
    const document = await getAccessibleDocument({} as never, DOC, 'read')
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...document, ...place } as never)
    expect((await check())?.url).toContain(path)
  })

  it('corrects a page that was named wrongly', async () => {
    vi.mocked(files.pageWords).mockResolvedValue(null)
    expect(await check({ page: 1 })).toMatchObject({ verdict: 'verbatim', page: 3 })
  })

  it('says a quote is absent only when there was a text to compare', async () => {
    expect(await check({ quote: 'höchstens 40 m' })).toMatchObject({ verdict: 'absent' })
    vi.mocked(files.pages).mockResolvedValue([page(1, ' ')])
    expect(await check()).toMatchObject({ verdict: 'unread' })
  })

  it('looks on to the last page of a long document', async () => {
    const LAST = 1_200
    const text = (number: number) => (number === 1_150 ? QUOTE : 'Deckblatt')
    vi.mocked(files.page).mockImplementation(async (_org, _id, number) => page(number, text(number)))
    vi.mocked(files.pages).mockImplementation(async (_org, _id, { from = 1, limit = LAST } = {}) =>
      Array.from({ length: Math.max(0, Math.min(limit, LAST + 1 - from)) }, (_, index) => page(from + index, text(from + index))))
    expect(await check()).toMatchObject({ verdict: 'verbatim', page: 1_150 })
    expect(await check({ quote: 'höchstens 40 m' })).toMatchObject({ verdict: 'absent' })
  })

  it('reads no text of a licensed copy', async () => {
    vi.mocked(licensedCopiesForAgent).mockResolvedValue(new Set([DOC]))
    expect(await check({ page: 3 })).toMatchObject({ verdict: 'unread' })
    expect(files.pages).not.toHaveBeenCalled()
    expect(files.page).not.toHaveBeenCalled()
  })

  it('names nothing about a document the person may not read', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new NotFoundError('Document not found'))
    expect(await check()).toEqual({ numbers: [1], documentId: DOC, quote: QUOTE, name: DOC, verdict: 'no-document' })
  })
})
