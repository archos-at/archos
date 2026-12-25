/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn().mockResolvedValue(undefined) }))
const fetchDraftFromBackend = vi.hoisted(() => vi.fn())
vi.mock('./draft-backend', () => ({ fetchDraftFromBackend }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { readConversationDraft } from './draft-preview'

const session = { organizationId: 'org-1', userId: 'u-1' } as AuthorizedSession

const reply = (body: unknown, bytes?: Uint8Array) => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  json: async () => body,
  arrayBuffer: async () => bytes!.buffer.slice(bytes!.byteOffset, bytes!.byteOffset + bytes!.byteLength),
})

describe('readConversationDraft', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns the text of a base64 HTML draft as content, decoding non-UTF-8 bytes', async () => {
    const latin1 = Uint8Array.from([0x3c, 0x70, 0x3e, 0x53, 0x74, 0x72, 0x61, 0xdf, 0x65, 0x3c, 0x2f, 0x70, 0x3e])
    fetchDraftFromBackend
      .mockResolvedValueOnce(reply({ path: '/drafts/a.html', encoding: 'base64', bytes: latin1.length, version: 1 }))
      .mockResolvedValueOnce(reply(null, latin1))

    const draft = await readConversationDraft(session, 'conv-1', '/drafts/a.html')

    expect(draft).toMatchObject({ encoding: 'base64', content: '<p>Straße</p>' })
  })

  it('leaves other base64 drafts without content', async () => {
    fetchDraftFromBackend.mockResolvedValueOnce(
      reply({ path: '/drafts/a.xlsx', encoding: 'base64', bytes: 9, version: 1 }),
    )

    const draft = await readConversationDraft(session, 'conv-1', '/drafts/a.xlsx')

    expect(draft).not.toHaveProperty('content')
    expect(fetchDraftFromBackend).toHaveBeenCalledTimes(1)
  })

  it('passes on the draft version the project last filed, so a reloaded card is not stale', async () => {
    fetchDraftFromBackend
      .mockResolvedValueOnce(reply({ path: '/drafts/a.xlsx', encoding: 'base64', bytes: 9, version: 3, filed_at_version: 3 }))
      .mockResolvedValueOnce(reply({ path: '/drafts/b.md', content: '# B', version: 2 }))

    expect(await readConversationDraft(session, 'conv-1', '/drafts/a.xlsx')).toMatchObject({ filedAtVersion: 3 })
    expect(await readConversationDraft(session, 'conv-1', '/drafts/b.md')).toMatchObject({ filedAtVersion: null })
  })

  it('passes on where the draft was filed, and shows the draft all the same when that record is torn', async () => {
    const filed = { documentId: 'doc-1', versionId: 'ver-1', contentHash: 'sha256:a', state: 'published', kind: '' }
    fetchDraftFromBackend
      .mockResolvedValueOnce(reply({ path: '/drafts/a.xlsx', encoding: 'base64', bytes: 9, version: 3, filed_at_version: 2, filed }))
      .mockResolvedValueOnce(reply({ path: '/drafts/b.md', content: '# B', version: 2, filed: { ...filed, versionId: '' } }))
      .mockResolvedValueOnce(reply({ path: '/drafts/c.md', content: '# C', version: 1 }))

    expect(await readConversationDraft(session, 'conv-1', '/drafts/a.xlsx')).toMatchObject({
      filing: { documentId: 'doc-1', versionId: 'ver-1', filedAtVersion: 2 },
    })
    expect(await readConversationDraft(session, 'conv-1', '/drafts/b.md')).toMatchObject({ content: '# B', filing: null })
    expect(await readConversationDraft(session, 'conv-1', '/drafts/c.md')).toMatchObject({ filing: null })
  })
})
