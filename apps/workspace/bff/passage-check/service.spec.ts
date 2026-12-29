import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getAccessibleDocument } from '@/lib/documents/access'
import { licensedCheckRefusal, licensedCopiesForAgent } from '@/lib/base-knowledge/door-guard'
import { isTextHeld } from '@/lib/base-knowledge/text-guard'
import { CORPUS_ORGANIZATION, corpusDocumentId, corpusFileId } from '@/lib/knowledge/corpus-files'
import { files } from '@/lib/files/client'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { checkPassages } from './service'

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({
  licensedCopiesForAgent: vi.fn(async () => new Set<string>()),
  licensedCheckRefusal: vi.fn(async () => null),
}))
vi.mock('@/lib/base-knowledge/text-guard', () => ({ isTextHeld: vi.fn(async () => false) }))
vi.mock('@/lib/base-knowledge/context/corpus-countries', () => ({ corpusCountriesFor: vi.fn(async () => ['AT']) }))
vi.mock('@/lib/cache', () => ({ getCached: (_key: string, _ttl: number, read: () => unknown) => read() }))
vi.mock('@/lib/agent-host-fetch', () => ({ agentHostFetch: vi.fn() }))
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
  vi.mocked(isTextHeld).mockReset().mockResolvedValue(false)
  vi.mocked(files.page).mockClear()
  vi.mocked(files.pages).mockClear()
  vi.mocked(agentHostFetch).mockImplementation(async () => Response.json({ files: [] }))
  vi.mocked(getAccessibleDocument).mockReset().mockResolvedValue({ id: DOC, organizationId: 'org_1', projectId: 'p-1', fileId: 'f-1', filename: 'Brandschutz.pdf', scope: 'project' } as never)
  vi.mocked(licensedCopiesForAgent).mockResolvedValue(new Set())
  vi.mocked(licensedCheckRefusal).mockReset().mockResolvedValue(null)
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

  it('opens the page a quote stands on with its words marked, and only the document where it does not stand', async () => {
    const link = new URL(String((await check())?.url), 'https://office.example.test')
    expect(Object.fromEntries(link.searchParams)).toEqual({ doc: DOC, highlight: QUOTE, page: '3' })
    const absent = new URL(String((await check({ quote: 'höchstens 40 m' }))?.url), 'https://office.example.test')
    expect(Object.fromEntries(absent.searchParams)).toEqual({ doc: DOC })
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

  it('names nothing about a document the person may not read', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new NotFoundError('Document not found'))
    expect(await check()).toEqual({ numbers: [1], documentId: DOC, quote: QUOTE, name: DOC, verdict: 'no-document' })
  })

  it('says whether a licensed copy’s quote stands and on which page, never where on it', async () => {
    vi.mocked(licensedCopiesForAgent).mockResolvedValue(new Set([DOC]))
    expect(await check({ page: 3 })).toMatchObject({ verdict: 'verbatim', page: 3 })
    const source = await check({ quote: 'höchstens 40 m' })
    expect(source).toMatchObject({ verdict: 'absent' })
    expect((await check({ page: 3 }))?.regions).toBeUndefined()
    expect((await check({ page: 3 }))?.storedDocumentId).toBeUndefined()
    expect(String((await check({ page: 3 }))?.url)).not.toContain('highlight')
  })

  it('says a licensed copy’s quote was not checked, never that it is missing, once the day’s checks are spent', async () => {
    vi.mocked(licensedCopiesForAgent).mockResolvedValue(new Set([DOC]))
    vi.mocked(licensedCheckRefusal).mockResolvedValue('Not checked: today’s checks are used up.')
    const source = await check({ page: 3 })
    expect(source).toMatchObject({ verdict: 'not-checked', page: 3 })
    expect(source?.reason).toContain('today')
    expect(files.pages).not.toHaveBeenCalled()
    expect(files.page).not.toHaveBeenCalled()
  })

  it('compares nothing of a held copy', async () => {
    vi.mocked(licensedCopiesForAgent).mockResolvedValue(new Set([DOC]))
    vi.mocked(isTextHeld).mockResolvedValue(true)
    expect(await check({ page: 3 })).toMatchObject({ verdict: 'unread' })
    expect(files.pages).not.toHaveBeenCalled()
    expect(files.page).not.toHaveBeenCalled()
  })
})

const released = (name: string, country: string | null) => ({ file_name: name, country_id: country, current_sha256: 'abc', state: 'ingested', display_title: `Titel ${name}` })

describe('checkPassages on base knowledge', () => {
  const asked = (name: string, quote = QUOTE) => checkPassages(session, { quotes: [{ documentId: corpusDocumentId(name), page: 3, quote }] }).then(({ answer }) => answer.sources[0])

  beforeEach(() => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new NotFoundError('Document not found'))
    vi.mocked(agentHostFetch).mockImplementation(async () =>
      Response.json({ files: [released('oib-4.pdf', 'AT'), released('din-18040.pdf', 'DE'), released('withdrawn.pdf', null)] }),
    )
  })

  it('finds a quote in a file released to the office, by the id search hands out', async () => {
    const source = await asked('oib-4.pdf')
    expect(source).toMatchObject({ name: 'Titel oib-4.pdf', kind: 'building_law', verdict: 'verbatim', page: 3, storedDocumentId: corpusDocumentId('oib-4.pdf') })
    expect(source?.url).toContain('/api/knowledge-base/documents/oib-4.pdf')
    expect(files.page).toHaveBeenCalledWith(CORPUS_ORGANIZATION, corpusFileId('oib-4.pdf', 'abc'), 3)
  })

  it.each([['din-18040.pdf'], ['withdrawn.pdf'], ['never-there.pdf']])('names nothing about %s: not released to the office', async (name) => {
    vi.mocked(agentHostFetch).mockClear()
    expect(await asked(name)).toEqual({ numbers: [1], documentId: corpusDocumentId(name), quote: QUOTE, name: corpusDocumentId(name), verdict: 'no-document' })
    expect(files.page).not.toHaveBeenCalled()
  })

  it('says unread, not missing, when the base knowledge could not be read', async () => {
    vi.mocked(agentHostFetch).mockRejectedValue(new Error('down'))
    expect(await asked('oib-4.pdf')).toMatchObject({ verdict: 'unread' })
  })
})
