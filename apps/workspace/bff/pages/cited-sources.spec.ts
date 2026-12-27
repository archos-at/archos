import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { editionAddresses } from '@/lib/base-knowledge/context/edition-addresses'
import { getAccessibleDocument } from '@/lib/documents/access'
import { draftWriter } from '@/lib/documents/draft-writer'
import { files } from '@/lib/files/client'
import { releasedCorpusFiles } from '@/lib/knowledge/released-corpus'
import { fetchRisDocument } from '@/lib/ris/document'
import { citationKey, citationOf } from '@/lib/text/page-citations'
import { readCitedSources } from './cited-sources'
import { citedSourcesSchema } from './cited-sources-wire'
import { maskedForAgent } from './screening'
import { requirePage } from './service'
import { readWorkingCopy, storedText } from './working-copy'

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ licensedCopiesForAgent: vi.fn(async () => new Set()), refuseLicensedFileForAgent: vi.fn() }))
vi.mock('@/lib/base-knowledge/context/edition-addresses', () => ({ editionAddresses: vi.fn() }))
vi.mock('@/lib/documents/draft-writer', () => ({ draftWriter: vi.fn() }))
vi.mock('@/lib/knowledge/released-corpus', () => ({ releasedCorpusFiles: vi.fn() }))
vi.mock('@/lib/ris/document', () => ({ fetchRisDocument: vi.fn() }))
vi.mock('@/lib/files/client', () => ({ files: { page: vi.fn(), pages: vi.fn(), pageWords: vi.fn(async () => null) } }))
vi.mock('./screening', () => ({ maskedForAgent: vi.fn(async (_organizationId: string, text: string) => text) }))
vi.mock('./service', () => ({ requirePage: vi.fn() }))
vi.mock('./working-copy', () => ({ readWorkingCopy: vi.fn(), storedText: vi.fn() }))

const session = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession
const PAGE = '11111111-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
const DOC = '5f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
const SECRET = '6f0c8a3e-2b7d-4e1a-9c6f-1d2e3f4a5b6c'
const GUIDE = 'richtlinie.pdf'
const LAW = 'https://www.ris.bka.gv.at/Dokumente/a.html'
const QUOTE = 'mindestens 1,20 m'
const page = (number: number, text: string) => ({ number, text, width: 600, height: 800 })
const document = { id: DOC, organizationId: 'org_1', projectId: 'p-1', fileId: 'f-1', filename: 'Konzept.pdf', scope: 'project', collectionName: 'project_1' }

const sourcesOf = async (markdown: string) => {
  vi.mocked(storedText).mockResolvedValue(markdown)
  return citedSourcesSchema.parse(await readCitedSources(session, PAGE)).sources
}
const cite = (attributes: string, label = 'Vom Autor genannt'): string => `:cite[${label}]{${attributes}}`

beforeEach(() => {
  vi.mocked(requirePage).mockReset().mockResolvedValue({ id: PAGE, organizationId: 'org_1' } as never)
  vi.mocked(readWorkingCopy).mockImplementation((_document, read) => read({ fileId: 'f-page', contentHash: 'hash' } as never))
  vi.mocked(draftWriter).mockResolvedValue({ by: 'person' })
  vi.mocked(editionAddresses).mockReset().mockResolvedValue([])
  vi.mocked(fetchRisDocument).mockReset().mockResolvedValue({ url: LAW, title: '', text: 'Bauwerke sind mindestens 1,20 m entfernt', truncated: false })
  vi.mocked(releasedCorpusFiles).mockReset().mockResolvedValue([{ fileName: GUIDE, displayTitle: 'Richtlinie Brandschutz', currentSha256: 'ab12' }])
  vi.mocked(getAccessibleDocument).mockReset().mockImplementation(async (_session, id) => {
    if (id !== DOC) throw new NotFoundError('Document not found')
    return document as never
  })
  vi.mocked(files.pages).mockReset().mockResolvedValue([page(1, 'Deckblatt'), page(3, 'Laufbreite mindestens 1,20 m')])
  vi.mocked(files.page).mockReset().mockImplementation(async (_org, _id, number) => page(number, number === 3 ? 'Laufbreite mindestens 1,20 m' : 'Deckblatt'))
})

describe('the sources of a page', () => {
  it('names a document as people know it, and opens it at the place the quote stands now', async () => {
    const [source] = await sourcesOf(`Text${cite(`document="${DOC}" page="1" clause="3.1" quote="${QUOTE}"`)}`)
    expect(source).toMatchObject({ title: 'Konzept.pdf', kind: 'project', documentId: DOC, projectId: 'p-1', shelf: 'project', page: 3, clause: '3.1', standing: 'verbatim' })
    expect(source?.key).toBe(citationKey(citationOf('x', { document: DOC, page: '1', clause: '3.1', quote: QUOTE })!))
    expect(source?.href).toMatch(new RegExp(`^/app/projects/p-1/files\\?doc=${DOC}&highlight=mindestens.*&page=3$`))
  })

  it('takes a file of the base knowledge for law, with the address its edition is published at', async () => {
    vi.mocked(editionAddresses).mockResolvedValue([{ corpusFile: GUIDE, url: 'https://example.org/richtlinie.pdf' }])
    const [source] = await sourcesOf(cite(`document="${GUIDE}" page="3" quote="${QUOTE}"`))
    expect(source).toMatchObject({
      title: 'Richtlinie Brandschutz',
      kind: 'building_law',
      documentId: null,
      fileName: GUIDE,
      shelf: 'base',
      href: `/api/knowledge-base/documents/${GUIDE}#page=3`,
      publicUrl: 'https://example.org/richtlinie.pdf',
      standing: 'verbatim',
    })
  })

  it('tells a reader without the document only what the author wrote', async () => {
    const [source] = await sourcesOf(cite(`document="${SECRET}" page="3" quote="${QUOTE}"`))
    expect(source).toEqual({
      key: citationKey(citationOf('x', { document: SECRET, page: '3', quote: QUOTE })!),
      title: 'Vom Autor genannt',
      kind: 'project',
      documentId: null,
      fileName: null,
      collection: null,
      shelf: null,
      projectId: null,
      href: null,
      publicUrl: null,
      page: 3,
      clause: null,
      quote: QUOTE,
      standing: 'no-document',
    })
    expect(files.pages).not.toHaveBeenCalled()
  })

  it('compares a law by its address with the text there, and leaves another site unread', async () => {
    const [verbatim, absent, web] = await sourcesOf([cite(`url="${LAW}" quote="${QUOTE}"`), cite(`url="${LAW}" quote="höchstens 40 m"`), cite(`url="https://example.org/a" quote="${QUOTE}"`)].join(' '))
    expect(verbatim).toMatchObject({ kind: 'building_law', publicUrl: LAW, href: null, standing: 'verbatim' })
    expect(absent).toMatchObject({ standing: 'absent' })
    expect(web).toMatchObject({ kind: 'web', publicUrl: 'https://example.org/a', standing: 'unread' })
  })

  it('says a quote no longer stands only of a law it could read whole', async () => {
    vi.mocked(fetchRisDocument).mockResolvedValueOnce({ url: LAW, title: '', text: 'Anfang', truncated: true }).mockRejectedValueOnce(new Error('unreachable'))
    const sources = await sourcesOf(`${cite(`url="${LAW}?1" quote="${QUOTE}"`)}${cite(`url="${LAW}?2" quote="${QUOTE}"`)}`)
    expect(sources.map(({ standing }) => standing)).toEqual(['unread', 'unread'])
  })

  it('takes the published address of an edition for law', async () => {
    const url = 'https://example.org/richtlinie.pdf'
    vi.mocked(editionAddresses).mockResolvedValue([{ corpusFile: null, url }])
    expect((await sourcesOf(cite(`url="${url}"`)))[0]).toMatchObject({ kind: 'building_law', standing: 'unquoted' })
  })

  it('never says the reader has no document while the base knowledge cannot be read', async () => {
    vi.mocked(releasedCorpusFiles).mockRejectedValue(new Error('unreachable'))
    expect((await sourcesOf(cite(`document="${GUIDE}" quote="${QUOTE}"`)))[0]).toMatchObject({ kind: 'building_law', standing: 'unread' })
  })

  it('has each place once and reads a document’s pages once', async () => {
    const first = cite(`document="${DOC}" quote="${QUOTE}"`)
    const sources = await sourcesOf(`${first} ${first} ${cite(`document="${DOC}" quote="Laufbreite"`)} ${cite(`document="${DOC}" page="2"`)}`)
    expect(sources.map(({ standing, page: at }) => [standing, at])).toEqual([['verbatim', 3], ['verbatim', 3], ['unquoted', 2]])
    expect(files.pages).toHaveBeenCalledTimes(1)
    expect(getAccessibleDocument).toHaveBeenCalledTimes(1)
  })

  it('shows an agent the sources of the text as it is masked for agents', async () => {
    vi.mocked(draftWriter).mockResolvedValue({ by: 'outside-agent' })
    vi.mocked(maskedForAgent).mockResolvedValueOnce(cite(`document="${DOC}" page="2"`, 'Verdeckt'))
    expect(await sourcesOf(cite(`document="${SECRET}"`))).toEqual([expect.objectContaining({ documentId: DOC })])
  })

  it('answers nobody who may not open the page', async () => {
    vi.mocked(requirePage).mockRejectedValue(new NotFoundError('Document not found'))
    await expect(readCitedSources(session, PAGE)).rejects.toThrow('Document not found')
  })
})
