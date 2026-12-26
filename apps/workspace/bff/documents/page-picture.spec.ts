/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn() }))
vi.mock('@/lib/base-knowledge/context/corpus-countries', () => ({ corpusCountriesFor: vi.fn(async () => ['AT']) }))
vi.mock('@/lib/cache', () => ({ getCached: (_key: string, _ttl: number, read: () => unknown) => read() }))
vi.mock('@/lib/agent-host-fetch', () => ({ agentHostFetch: vi.fn() }))
vi.mock('@/lib/files/client', () => ({ files: { picture: vi.fn() } }))

import { agentHostFetch } from '@/lib/agent-host-fetch'
import { files } from '@/lib/files/client'
import { CORPUS_ORGANIZATION, corpusDocumentId, corpusFileId } from '@/lib/knowledge/corpus-files'
import { basePagePicture } from './page-picture'

const released = (name: string, country: string | null) => ({ file_name: name, country_id: country, current_sha256: 'abc', state: 'ingested' })

beforeEach(() => {
  vi.mocked(files.picture).mockReset().mockResolvedValue(new Response('jpeg'))
  vi.mocked(agentHostFetch).mockImplementation(async () =>
    Response.json({ files: [released('guide.pdf', 'AT'), released('foreign.pdf', 'DE'), released('withdrawn.pdf', null)] }),
  )
})

describe('a page of base knowledge as a picture', () => {
  it('is drawn for a file released to the office, and not cached', async () => {
    const answer = await basePagePicture('org_1', corpusDocumentId('guide.pdf'), 3)
    expect(answer?.headers.get('Content-Type')).toBe('image/jpeg')
    expect(answer?.headers.get('Cache-Control')).toBe('no-store')
    expect(files.picture).toHaveBeenCalledWith(CORPUS_ORGANIZATION, corpusFileId('guide.pdf', 'abc'), 3, undefined)
  })

  it.each([['foreign.pdf'], ['withdrawn.pdf'], ['never.pdf']])('is not drawn for %s', async (name) => {
    expect(await basePagePicture('org_1', corpusDocumentId(name), 3)).toBeNull()
    expect(files.picture).not.toHaveBeenCalled()
  })
})
