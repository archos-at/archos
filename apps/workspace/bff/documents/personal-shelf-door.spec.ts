// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({ findDocumentInOrg: vi.fn(), folderIsInBin: vi.fn(async () => false) }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ isFolderVisibleTo: vi.fn(), requireFolderWrite: vi.fn() }))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))
vi.mock('@/lib/authz/organizations', () => ({ canManageOfficeShelf: vi.fn() }))

import { type ActingOrigin, runAsActingSession } from '@/lib/agent-api/acting-session'
import type { CallDoor } from '@/lib/agent-api/call-door'
import { callDoorOf } from '@/lib/agent-api/call-origin'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import { AGENT_KIND } from '@/lib/agent-kind'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { applierOrigin, type AppliedProposal } from '@/lib/proposals/applier-origin'
import { makeDocument } from '@/test-utils/db-fixtures'
import { getAccessibleDocument } from './access'
import { mayReachPersonalShelf } from './personal-shelf-door'
import { findDocumentInOrg } from './repository'
import { personalShelf } from './shelf'
import { requireShelfRead, requireShelfWrite } from './shelf-authz'

const me = { organizationId: 'org-1', userId: 'u-me' } as AuthorizedSession
const through = <T>(door: CallDoor, fn: () => Promise<T>): Promise<T> =>
  runAsActingSession(me, fn, 'agent', { door, sessionSource: door === 'mcp' ? 'mcp' : 'ui' })

beforeEach(() => vi.clearAllMocks())

const ownCard = (applier: AuthorizedSession): AppliedProposal => ({
  session: applier,
  proposalId: 'prop-1',
  projectId: null,
  onBehalfOf: 'u-me',
  ownShelfOf: 'u-me',
})

const IN_PRODUCT_DOOR = callDoorOf({ principal: { actor: AGENT_KIND } as AgentPrincipal })

describe('which doors reach a person’s own shelf (ADR-0193)', () => {
  it('lets the person in the app and their own mcp agent in', async () => {
    expect(mayReachPersonalShelf(me)).toBe(true)
    expect(await through('mcp', async () => mayReachPersonalShelf(me))).toBe(true)
  })

  it.each<CallDoor>(['a2a', 'platform', IN_PRODUCT_DOOR])('lets the %s door reach nothing', async (door) => {
    expect(await through(door, async () => mayReachPersonalShelf(me))).toBe(false)
    await expect(through(door, () => requireShelfRead(me, personalShelf('u-me')))).rejects.toBeInstanceOf(NotFoundError)
  })

  it.each<CallDoor>(['a2a', 'platform'])('lets the %s door reach nothing, even carrying an owner’s accepted card', async (door) => {
    const forged = { door, sessionSource: 'ui' as const, ...applierOrigin(ownCard(me)) }
    expect(forged.ownShelfApplier).toBe('u-me')
    expect(await runAsActingSession(me, async () => mayReachPersonalShelf(me), 'person', forged)).toBe(false)
  })
})

describe('a card the person accepts, filed in their own chat for their own shelf', () => {
  const colleague = { organizationId: 'org-1', userId: 'u-colleague' } as AuthorizedSession
  const applying = (applier: AuthorizedSession, origin: ActingOrigin, shelfOf = applier.userId) =>
    runAsActingSession(applier, () => requireShelfWrite(applier, personalShelf(shelfOf)), 'person', origin)

  it('accepted by its owner, files on the owner’s shelf', async () => {
    const origin = applierOrigin(ownCard(me))
    expect(origin).toEqual({ proposalId: 'prop-1', ownShelfApplier: 'u-me' })
    expect(await runAsActingSession(me, async () => mayReachPersonalShelf(me), 'person', origin)).toBe(true)
    await expect(applying(me, origin)).resolves.toBeUndefined()
  })

  it('accepted by someone else, reaches neither shelf', async () => {
    const origin = applierOrigin({ ...ownCard(me), session: colleague })
    expect(origin).toEqual({ proposalId: 'prop-1' })
    await expect(applying(colleague, origin)).rejects.toBeInstanceOf(NotFoundError)
    await expect(applying(colleague, origin, 'u-me')).rejects.toBeInstanceOf(NotFoundError)
    const named = { proposalId: 'prop-1', ownShelfApplier: 'u-me' }
    expect(await runAsActingSession(colleague, async () => mayReachPersonalShelf(colleague), 'person', named)).toBe(false)
  })

  it.each<[string, Partial<AppliedProposal>]>([
    ['a card without the record', { ownShelfOf: null }],
    ['a card in a project', { projectId: 'p-1' }],
    ['a card filed for someone else', { onBehalfOf: 'u-colleague', ownShelfOf: 'u-colleague' }],
  ])('refuses %s, accepted by its owner', async (_case, change) => {
    const origin = applierOrigin({ ...ownCard(me), ...change })
    expect(origin).toEqual({ proposalId: 'prop-1' })
    await expect(applying(me, origin)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('refuses a call that applies no card and names no door', async () => {
    expect(applierOrigin({ ...ownCard(me), proposalId: undefined })).toEqual({})
    expect(await runAsActingSession(me, async () => mayReachPersonalShelf(me), 'agent')).toBe(false)
    await expect(applying(me, {})).rejects.toBeInstanceOf(NotFoundError)
  })

  it('refuses a turn writing directly: it writes nothing there, with or without the card’s mark', async () => {
    const pinned = { ...me, pinnedForTurn: true } as AuthorizedSession
    const turn = { door: IN_PRODUCT_DOOR, sessionSource: 'ui' as const }
    await expect(
      runAsActingSession(pinned, () => requireShelfWrite(pinned, personalShelf('u-me')), 'agent', turn),
    ).rejects.toBeInstanceOf(NotFoundError)
    await expect(applying(pinned, applierOrigin(ownCard(pinned)))).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('a turn’s pinned session, as the internal routes resolve it for the in-product agent', () => {
  const pinned = { ...me, pinnedForTurn: true } as AuthorizedSession

  it('reaches nothing of the shelf, not even its own requester’s document', async () => {
    expect(mayReachPersonalShelf(pinned)).toBe(false)
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'd-own', scope: 'personal', projectId: null, ownerUserId: 'u-me' }))
    await expect(getAccessibleDocument(pinned, 'd-own')).rejects.toBeInstanceOf(NotFoundError)
    await expect(requireShelfRead(pinned, personalShelf('u-me'))).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('an mcp caller never reaches a colleague’s shelf', () => {
  it('reads its own document, and finds none of a colleague’s', async () => {
    const own = makeDocument({ id: 'd-own', scope: 'personal', projectId: null, ownerUserId: 'u-me' })
    vi.mocked(findDocumentInOrg).mockResolvedValue(own)
    await expect(through('mcp', () => getAccessibleDocument(me, 'd-own'))).resolves.toBe(own)

    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...own, id: 'd-theirs', ownerUserId: 'u-colleague' })
    await expect(through('mcp', () => getAccessibleDocument(me, 'd-theirs'))).rejects.toBeInstanceOf(NotFoundError)
    await expect(through('mcp', () => requireShelfRead(me, personalShelf('u-colleague')))).rejects.toBeInstanceOf(NotFoundError)
  })
})
