import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { licensedCopiesForAgent } from '@/lib/base-knowledge/door-guard'
import { getAccessibleDocument } from '@/lib/documents/access'
import { files } from '@/lib/files/client'
import { CORPUS_ORGANIZATION, corpusDocumentId, corpusFileId } from '@/lib/knowledge/corpus-files'
import { releasedCorpusFiles } from '@/lib/knowledge/released-corpus'
import { draftWriter } from '@/lib/documents/draft-writer'
import { readVersionContent } from '@/lib/documents/version-content'
import { draftTextFromAgent, withCheckedCitations } from './agent-citations'
import { changeRefused, refusalWords } from './page-change'

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/draft-writer', () => ({ draftWriter: vi.fn() }))
vi.mock('@/lib/documents/version-content', () => ({ readVersionContent: vi.fn(async () => 'Alt') }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ licensedCopiesForAgent: vi.fn() }))
vi.mock('@/lib/base-knowledge/context/edition-addresses', () => ({ editionAddresses: vi.fn(async () => []) }))
vi.mock('@/lib/knowledge/released-corpus', () => ({ releasedCorpusFiles: vi.fn() }))
vi.mock('@/lib/files/client', () => ({ files: { page: vi.fn(), pages: vi.fn(), pageWords: vi.fn(async () => null) } }))

const session = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession
const DOC = '5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
const FAR = '6f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
const GUIDE = 'richtlinie.pdf'
const QUOTE = 'mindestens 1,20 m'
const page = (number: number, text: string) => ({ number, text, width: 600, height: 800 })

const cite = (attributes: string, label = 'Konzept, S. 1'): string => `Die Breite.:cite[${label}]{${attributes}}`
const checked = async (after: string, before = '') => {
  const result = await withCheckedCitations(session, before, after)
  return result.ok ? result.text : refusalWords(result.refusal)
}

beforeEach(() => {
  vi.mocked(licensedCopiesForAgent).mockReset().mockResolvedValue(new Set())
  vi.mocked(releasedCorpusFiles).mockReset().mockResolvedValue([{ fileName: GUIDE, displayTitle: 'Richtlinie', currentSha256: 'ab12' }])
  vi.mocked(getAccessibleDocument).mockReset().mockImplementation(async (_session, id) => {
    if (id !== DOC) throw new NotFoundError('Document not found')
    return { id: DOC, organizationId: 'org_1', projectId: 'p-1', fileId: 'f-1', filename: 'Konzept.pdf', scope: 'project' } as never
  })
  vi.mocked(files.pages).mockReset().mockResolvedValue([page(1, 'Deckblatt'), page(3, 'Laufbreite mindestens 1,20 m')])
  vi.mocked(files.page).mockReset().mockImplementation(async (_org, _id, number) => page(number, number === 3 ? 'Laufbreite mindestens 1,20 m' : 'Deckblatt'))
})

describe('what an agent cites on a page', () => {
  it('stays as written when the quote stands there', async () => {
    const text = cite(`document="${DOC}" page="3" quote="${QUOTE}"`, 'Konzept, S. 3')
    expect(await checked(text)).toBe(text)
  })

  it('has its page put right, in the label too', async () => {
    expect(await checked(cite(`document="${DOC}" page="1" clause="2" quote="${QUOTE}"`))).toBe(cite(`document="${DOC}" page="3" clause="2" quote="${QUOTE}"`, 'Konzept, S. 3'))
  })

  it('is refused by name, every quote at once that does not stand there', async () => {
    const wrong = cite(`document="${DOC}" page="3" quote="höchstens 40 m"`)
    const refusal = await checked(`${wrong}${cite(`document="${DOC}" quote="${QUOTE}"`)}${cite(`document="${GUIDE}" quote="nie gesagt"`, 'Richtlinie')}`)
    expect(refusal).toContain('`Konzept, S. 1` "höchstens 40 m", `Richtlinie` "nie gesagt"')
    expect(refusal).toContain('or leave `quote` out')
    await expect(withCheckedCitations(session, '', wrong).then((result) => (result.ok ? null : changeRefused(result.refusal)))).resolves.toMatchObject({
      status: 422,
      details: { reason: 'quote_absent', quotes: ['höchstens 40 m'] },
    })
  })

  it.each([
    ['by its file name', GUIDE.toUpperCase()],
    ['by the id a passage prints', corpusDocumentId(GUIDE)],
  ])('is held against a file of the base knowledge named %s', async (_, document) => {
    expect(await checked(cite(`document="${document}" page="1" quote="${QUOTE}"`))).toContain('page="3"')
    expect(files.page).toHaveBeenCalledWith(CORPUS_ORGANIZATION, corpusFileId(GUIDE, 'ab12'), 1)
    expect(await checked(cite(`document="${document}" quote="höchstens 40 m"`))).toContain('nothing was changed')
  })

  it('names a source that exists', async () => {
    expect(await checked(cite('document="Baugesetz"'))).toContain('"Baugesetz", which is neither a document id nor a file of the base knowledge')
  })

  it.each([
    ['without a quote', cite(`document="${DOC}" page="1"`)],
    ['at an address', cite(`url="https://example.org/a" quote="höchstens 40 m"`)],
    ['of a document the person may not open', cite(`document="${FAR}" page="1" quote="höchstens 40 m"`)],
  ])('is taken %s', async (_, text) => {
    expect(await checked(text)).toBe(text)
  })

  it('is taken unread from a licensed copy, or when nothing can be read now', async () => {
    const text = cite(`document="${DOC}" page="3" quote="höchstens 40 m"`)
    vi.mocked(licensedCopiesForAgent).mockResolvedValue(new Set([DOC]))
    expect(await checked(text)).toBe(text)
    expect(files.pages).not.toHaveBeenCalled()

    vi.mocked(licensedCopiesForAgent).mockResolvedValue(new Set())
    vi.mocked(files.page).mockRejectedValue(new Error('unreachable'))
    expect(await checked(text)).toBe(text)

    vi.mocked(releasedCorpusFiles).mockRejectedValue(new Error('unreachable'))
    const guide = cite(`document="${GUIDE}" quote="höchstens 40 m"`)
    expect(await checked(guide)).toBe(guide)
  })

  it('is not judged again when it stood on the page before', async () => {
    const old = cite(`document="${DOC}" page="3" quote="höchstens 40 m"`)
    expect(await checked(`${old} Neu.`, old)).toBe(`${old} Neu.`)
    expect(getAccessibleDocument).not.toHaveBeenCalled()
  })
})

describe('a passage id an agent leaves in a page', () => {
  it('is refused with what to write instead', async () => {
    const refusal = await checked('Die Breite beträgt 1,20 m. [S45]')
    expect(refusal).toContain('`[S45]`')
    expect(refusal).toContain(':cite[Title, clause, page]{document="…" page="…" clause="…" quote="…"}')
    expect(refusal).toContain('instead of from a script')
  })

  it.each([
    ['in code', 'Raum `[S12]`', ''],
    ['that stood there before', 'Alt [S12] und neu', 'Alt [S12]'],
  ])('is taken %s', async (_, after, before) => {
    expect(await checked(after, before)).toBe(after)
  })
})

describe('the whole text of a draft', () => {
  const sent = (content: string) => draftTextFromAgent(session, DOC, 'v-1', content)
  const isStored = (over: object) => vi.mocked(getAccessibleDocument).mockResolvedValue({ id: DOC, organizationId: 'org_1', projectId: 'p-1', fileId: 'f-1', filename: 'Notiz.md', scope: 'project', ...over } as never)

  it('is held to the same from an agent, where the document is a page', async () => {
    vi.mocked(draftWriter).mockResolvedValue({ by: 'agent' } as never)
    isStored({ contentType: 'text/markdown' })
    await expect(sent('Breite [S45]')).rejects.toMatchObject({ status: 422, details: { reason: 'passage_id' } })
    isStored({ filename: 'Notiz.txt', contentType: 'text/plain' })
    expect(await sent('Breite [S45]')).toBe('Breite [S45]')
  })

  it('is what a person sent, unread', async () => {
    vi.mocked(draftWriter).mockResolvedValue({ by: 'person' })
    expect(await sent('Breite [S45]')).toBe('Breite [S45]')
    expect(readVersionContent).not.toHaveBeenCalled()
  })
})
