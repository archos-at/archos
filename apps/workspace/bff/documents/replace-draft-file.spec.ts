/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./lifecycle', () => ({ replaceVersionFile: vi.fn() }))
vi.mock('./upload-admission', () => ({ admitFileBeforeReading: vi.fn() }))
vi.mock('@/lib/storage/service', () => ({ assertWithinStorageQuota: vi.fn() }))
vi.mock('./draft-writer', async (original) => ({
  ...(await original<typeof import('./draft-writer')>()),
  draftWriter: vi.fn(),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { draftWriter } from './draft-writer'
import { replaceVersionFile } from './lifecycle'
import { replaceDraftFile } from './replace-draft-file'
import { version } from './version-content.fixtures'

const session = { userId: 'user_1', organizationId: 'org_1', email: 'a@example.test' } as AuthorizedSession
const pdf = () => new File([new Uint8Array([37, 80, 68, 70])], 'Grundriss.pdf', { type: 'application/pdf' })

const writtenAs = async () => {
  await replaceDraftFile(session, 'doc_1', 'v2', pdf(), 'h1')
  const [, , , , options] = vi.mocked(replaceVersionFile).mock.calls[0] ?? []
  return options
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(replaceVersionFile).mockResolvedValue(version({ id: 'v2' }))
})

describe('replacing a draft’s file writes as the caller is (the door’s document-upload `as: draft`)', () => {
  it('writes a person’s file as the person', async () => {
    vi.mocked(draftWriter).mockResolvedValue({ by: 'person' })
    expect(await writtenAs()).toMatchObject({ op: 'replace_file', supplier: 'person' })
  })

  it('holds the in-product agent to a draft it made in its own chat, as an edit of the text does', async () => {
    const origin = { conversationId: 'conv_1', locale: 'de' as const }
    vi.mocked(draftWriter).mockResolvedValue({ by: 'agent', origin })
    expect(await writtenAs()).toMatchObject({ op: 'replace_file', actingHuman: false, supplier: 'agent', agentOwnOnly: true, origin })
  })

  it('writes an outside agent’s file as the person whose token it holds, not as a human at the keyboard', async () => {
    vi.mocked(draftWriter).mockResolvedValue({ by: 'outside-agent' })
    expect(await writtenAs()).toMatchObject({ op: 'replace_file', actingHuman: false, supplier: 'person' })
  })
})
