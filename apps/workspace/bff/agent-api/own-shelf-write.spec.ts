/**
 * @vitest-environment node
 *
 * The in-product agent writes on the person's own shelf, by itself or with a
 * card to accept, only when the turn may use it: the person's own chat without
 * a project, under the turn's signed decision (ADR-0193).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

vi.mock('./personal-shelf-read', () => ({ admitPersonalShelfRead: vi.fn(async () => true) }))
vi.mock('./operation-targets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./operation-targets')>()),
  placesOf: vi.fn(async () => []),
}))

import { ForbiddenError } from '@/lib/api/errors'
import { READ_REFUSALS } from './conversation-audience'
import { placesOf } from './operation-targets'
import { admitOwnShelfWrite, type WritingParty } from './own-shelf-write'
import { admitPersonalShelfRead } from './personal-shelf-read'

const party = (projectId: string | null = null): WritingParty => ({
  session: { organizationId: 'org_1', userId: 'user_me', pinnedForTurn: true } as AuthorizedSession,
  conversationId: 's_c',
  projectId,
  answerMessageId: null,
  decision: null,
})
const UPLOAD = { path: '/api/documents/upload' } as const
const SHELF_FOLDER = { path: '/api/personal-shelf/folders' } as const
const PERSONAL_UPLOAD = { body: { fields: { scope: 'personal' }, files: [] } }

beforeEach(() => vi.clearAllMocks())

describe('a write on the person’s own shelf', () => {
  it('records nothing, and admits nothing, for a change that names no one’s shelf', async () => {
    await expect(admitOwnShelfWrite(party('p-1'), UPLOAD, { body: { scope: 'project' } }, [])).resolves.toBeNull()
    expect(admitPersonalShelfRead).not.toHaveBeenCalled()
  })

  it.each([
    ['an upload with scope personal', UPLOAD, PERSONAL_UPLOAD],
    ['a route of the shelf’s folders', SHELF_FOLDER, {}],
  ])('records the proposer’s own shelf for %s, filed in their own chat', async (_case, op, input) => {
    await expect(admitOwnShelfWrite(party(), op, input, [])).resolves.toBe('user_me')
    expect(admitPersonalShelfRead).toHaveBeenCalledTimes(1)
  })

  it('records it for a change naming a document on the shelf', async () => {
    vi.mocked(placesOf).mockResolvedValueOnce([
      { conversationId: null, projectId: null, document: { folderId: null, passedScreening: true, personal: true } },
    ] as never)
    const targets = [{ type: 'document' as const, id: 'd-own' }]
    await expect(admitOwnShelfWrite(party(), { path: '/api/documents/[id]' }, {}, targets)).resolves.toBe('user_me')
  })

  it('is refused where the turn may not use the shelf: a shared chat, no decision, or a project', async () => {
    vi.mocked(admitPersonalShelfRead).mockResolvedValueOnce(false)
    await expect(admitOwnShelfWrite(party(), SHELF_FOLDER, {}, [])).rejects.toThrow(
      new ForbiddenError(READ_REFUSALS.personalShelf),
    )
    vi.mocked(admitPersonalShelfRead).mockClear()
    await expect(admitOwnShelfWrite(party('p-1'), SHELF_FOLDER, {}, [])).rejects.toBeInstanceOf(ForbiddenError)
    expect(admitPersonalShelfRead).not.toHaveBeenCalled()
  })
})
