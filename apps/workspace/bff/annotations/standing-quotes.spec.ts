/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ bytes: vi.fn(), findDocumentVersion: vi.fn() }))
vi.mock('@/lib/files/client', () => ({ files: { bytes: mocks.bytes } }))
vi.mock('@/lib/documents/version-repository', () => ({ findDocumentVersion: mocks.findDocumentVersion }))

import type { Document } from '@/lib/db/schema/documents'
import type { Passage } from './passage-wire'
import { quotesStandingIn } from './standing-quotes'

const PAGE = { id: 'doc_b', organizationId: 'org-1', filename: 'Notiz.md', contentType: 'text/markdown', authoredBy: 'user', scope: 'project', screeningOutcome: 'clean', contentHash: 'sha256:new', screenedHash: 'sha256:new' } as unknown as Document
const VERSION = { id: 'v4', state: 'published', fileId: 'file_4', contentHash: 'sha256:new', screenedHash: 'sha256:new' }
const quote = (exact: string): Passage => ({ exact, prefix: '', suffix: '' })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.findDocumentVersion.mockResolvedValue(VERSION)
  mocks.bytes.mockImplementation(async () => new Response('Die **Tür** im [Plan](/app/documents?doc=1) ist breit.'))
})

describe('which quotes stand in a version of a text', () => {
  it('finds words as the reader sees them and as the Markdown writes them', async () => {
    const stands = await quotesStandingIn(PAGE, 'v4')

    expect(mocks.findDocumentVersion).toHaveBeenCalledWith('v4', 'doc_b', 'org-1')
    expect(stands(quote('Tür im Plan ist'))).toBe(true)
    expect(stands(quote('[Plan](/app/documents?doc=1) ist breit'))).toBe(true)
    expect(stands(quote('Die Tür ist schmal'))).toBe(false)
  })

  it.each([
    ['is no text', { ...PAGE, filename: 'EG.pdf', contentType: 'application/pdf' } as Document, VERSION],
    ['has not passed the screening', PAGE, { ...VERSION, contentHash: 'sha256:unread', screenedHash: null }],
  ])('finds none in a file that %s, and does not read it', async (_, document, version) => {
    mocks.findDocumentVersion.mockResolvedValue(version)

    expect((await quotesStandingIn(document, 'v4'))(quote('Tür'))).toBe(false)
    expect(mocks.bytes).not.toHaveBeenCalled()
  })

  it('finds none when the file cannot be read just now', async () => {
    mocks.bytes.mockRejectedValue(new Error('files are unavailable'))

    expect((await quotesStandingIn(PAGE, 'v4'))(quote('Tür'))).toBe(false)
  })
})
