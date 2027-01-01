/**
 * @vitest-environment node
 *
 * The providers beside the documents, with their SQL mocked: what each asks
 * the repository, how a row becomes a hit, and the two rules that live in
 * TypeScript rather than SQL: a withheld conversation is never reported, and a
 * project is matched in memory over the reach. The SQL itself is proved
 * against Postgres in `providers.integration.spec.ts`.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { makeProject } from '@/test-utils/db-fixtures'
import type { ReachedProject, SearchReach } from './reach'

vi.mock('@/lib/db/tenant-context', () => ({
  withTenant: (_scope: unknown, run: () => unknown) => run(),
}))
vi.mock('./providers-repository', () => ({
  SEARCH_TOTAL_CAP: 1000,
  searchAnnotationRows: vi.fn(),
  searchFolderRows: vi.fn(),
  searchConversationRows: vi.fn(),
}))
vi.mock('@/lib/conversations/restricted-use', () => ({ lockedConversationIds: vi.fn() }))

import { lockedConversationIds } from '@/lib/conversations/restricted-use'
import { runAsActingSession } from '@/lib/agent-api/acting-session'
import {
  conversationReachOf,
  conversationTagsNamedBy,
  searchAnnotations,
  searchConversations,
  searchProjects,
} from './providers'
import {
  searchAnnotationRows,
  searchConversationRows,
} from './providers-repository'

const P1 = '00000000-0000-4000-8000-000000000001'
const P2 = '00000000-0000-4000-8000-000000000002'

const reached = (id: string, name: string, address?: string): ReachedProject => ({
  project: makeProject({
    id,
    name,
    organizationId: 'org_1',
    profile: {
      facts: address
        ? {
            site_address: {
              value: address,
              confidence: 'confirmed',
              source: 'onboarding',
              updatedAt: '2026-01-01',
            },
          }
        : {},
      goals: {},
      unknowns: [],
      assumptions: {},
    },
  }),
  hiddenFolderIds: [],
  collections: [],
  reviewsQuarantine: false,
})

const reach = (overrides: Partial<SearchReach> = {}): SearchReach => ({
  organizationId: 'org_1',
  userId: 'user_me',
  scope: { kind: 'office' },
  projects: [
    reached(P1, 'Wohnbau Hubergasse', 'Hubergasse 14, Wien'),
    reached(P2, 'Schule Lindengasse'),
  ],
  officeShelf: null,
  folderIds: null,
  ...overrides,
})

const session = { userId: 'user_me', organizationId: 'org_1' } as AuthorizedSession

beforeEach(() => vi.clearAllMocks())

describe('searchProjects', () => {
  it('matches the name or the site address, any case, a name match first', () => {
    const found = searchProjects(reach(), 'GASSE', { limit: 10, offset: 0 })
    expect(found.total).toBe(2)
    expect(found.hits.map((hit) => hit.name)).toEqual(['Schule Lindengasse', 'Wohnbau Hubergasse'])
    const byAddress = searchProjects(reach(), 'wien', { limit: 10, offset: 0 })
    expect(byAddress.hits).toEqual([
      {
        kind: 'project',
        id: P1,
        name: 'Wohnbau Hubergasse',
        status: 'active',
        excerpt: 'Hubergasse 14, Wien',
      },
    ])
  })

  it('only finds projects in reach, and pages', () => {
    expect(searchProjects(reach({ projects: [] }), 'Schule', { limit: 10, offset: 0 })).toEqual({
      hits: [],
      total: 0,
    })
    const page = searchProjects(reach(), 'gasse', { limit: 1, offset: 1 })
    expect(page.total).toBe(2)
    expect(page.hits.map((hit) => hit.id)).toEqual([P1])
  })
})

describe('conversationTagsNamedBy', () => {
  it('names a topic by its key, a legacy key, or its label in either language', () => {
    expect(conversationTagsNamedBy('Brandschutz')).toEqual(['fire_safety'])
    expect(conversationTagsNamedBy('fire safety')).toEqual(['fire_safety'])
    expect(conversationTagsNamedBy('schall')).toEqual(['sound_insulation'])
    expect(conversationTagsNamedBy('xy')).toEqual([])
  })
})

describe('conversationReachOf', () => {
  it('reads the whole office with the unstamped rows, a project alone without them, and nothing on a shelf or in a folder', () => {
    expect(conversationReachOf(reach())).toEqual({ projectIds: [P1, P2], withoutContainer: true })
    expect(conversationReachOf(reach({ scope: { kind: 'project', projectId: P1 } }))).toEqual({
      projectIds: [P1],
      withoutContainer: false,
    })
    expect(
      conversationReachOf(reach({ scope: { kind: 'project', projectId: P1, folderId: P2 } }))
    ).toEqual({
      projectIds: [],
      withoutContainer: false,
    })
    expect(conversationReachOf(reach({ scope: { kind: 'office_shelf' } }))).toEqual({
      projectIds: [],
      withoutContainer: false,
    })
  })
})

describe('searchConversations', () => {
  const row = (id: string, title: string, projectId: string | null = P1, extra: { createdBy?: string; personalShelfUsedAt?: Date | null; connectorsUsedAt?: Date | null } = {}) => ({
    id,
    projectId,
    title,
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    createdBy: 'user_me',
    personalShelfUsedAt: null,
    connectorsUsedAt: null,
    matchedMessage: null,
    ...extra,
  })

  describe('a chat that read its owner’s shelf (ADR-0193)', () => {
    const shelfUsed = new Date('2026-11-01T00:00:00Z')
    const rows = () => [
      row('s_own_shelf', 'Brandschutz privat', null, { personalShelfUsedAt: shelfUsed }),
      row('s_their_shelf', 'Brandschutz Kollegin', null, { createdBy: 'user_ina', personalShelfUsedAt: shelfUsed }),
      row('s_plain', 'Brandschutz Stiege', null),
    ]
    const ids = (found: { hits: { id: string }[] }) => found.hits.map((hit) => hit.id)
    const search = () => searchConversations(session, reach(), 'Brandschutz', { limit: 10, offset: 0 })

    beforeEach(() => {
      vi.mocked(searchConversationRows).mockResolvedValue(rows())
      vi.mocked(lockedConversationIds).mockResolvedValue(new Set())
    })

    it('stays in the person’s own search', async () => {
      expect(ids(await search())).toEqual(['s_own_shelf', 's_their_shelf', 's_plain'])
    })

    it('is left out of an agent’s search, even its owner’s, unless the call may read the owner’s shelf', async () => {
      const asAgent = await runAsActingSession(session, search, 'agent')
      expect(ids(asAgent)).toEqual(['s_plain'])
      const asOwnersShelfTurn = await runAsActingSession(session, search, 'agent', { ownShelfReadable: true })
      expect(ids(asOwnersShelfTurn)).toEqual(['s_own_shelf', 's_plain'])
    })
  })

  it('drops a withheld conversation before it is counted or shown', async () => {
    vi.mocked(searchConversationRows).mockResolvedValue([
      row('s_locked', 'Brandschutz Vertrag'),
      row('s_open', 'Brandschutz Stiege', null),
    ])
    vi.mocked(lockedConversationIds).mockResolvedValue(new Set(['s_locked']))

    const found = await searchConversations(session, reach(), 'Brandschutz', {
      limit: 10,
      offset: 0,
    })

    expect(searchConversationRows).toHaveBeenCalledWith(
      'org_1',
      'user_me',
      { projectIds: [P1, P2], withoutContainer: true },
      'Brandschutz',
      ['fire_safety']
    )
    expect(lockedConversationIds).toHaveBeenCalledWith(session, [
      { id: 's_locked', projectId: P1 },
      { id: 's_open', projectId: null },
    ])
    expect(found).toEqual({
      total: 1,
      hits: [
        {
          kind: 'conversation',
          id: 's_open',
          title: 'Brandschutz Stiege',
          excerpt: null,
          messageId: null,
          projectId: null,
          projectName: null,
          updatedAt: '2026-10-01T00:00:00.000Z',
        },
      ],
    })
  })

  it('quotes the message that matched when the title does not say why', async () => {
    vi.mocked(lockedConversationIds).mockResolvedValue(new Set())
    vi.mocked(searchConversationRows).mockResolvedValue([
      { ...row('s_open', 'Stiegenhaus'), matchedMessage: { id: 'm_7', content: 'Welche **Türbreite** gilt\nim Fluchtweg?' } },
    ])
    const found = await searchConversations(session, reach(), 'Fluchtweg', { limit: 10, offset: 0 })
    expect(found.hits[0]).toMatchObject({ title: 'Stiegenhaus', excerpt: 'Welche Türbreite gilt im Fluchtweg?', messageId: 'm_7' })
  })

  it('says there may be more once the candidates stopped at the cap', async () => {
    vi.mocked(lockedConversationIds).mockResolvedValue(new Set())
    vi.mocked(searchConversationRows).mockResolvedValue(Array.from({ length: 1000 }, (_, n) => row(`s_${n}`, 'Stiege')))

    const found = await searchConversations(session, reach(), 'Stiege', { limit: 10, offset: 0 })

    expect(found).toMatchObject({ total: 1000, totalIsLowerBound: true })
  })

  it('asks nothing for blank text', async () => {
    expect(await searchConversations(session, reach(), '  ', { limit: 10, offset: 0 })).toEqual({
      hits: [],
      total: 0,
    })
    expect(searchConversationRows).not.toHaveBeenCalled()
  })
})

describe('searchAnnotations', () => {
  const annotation = {
    id: 'a1',
    documentId: 'd1',
    filename: 'EG.pdf',
    displayName: null,
    scope: 'project' as const,
    projectId: P1,
    projectName: 'Wohnbau Hubergasse',
    kind: 'defect',
    status: 'open',
    body: 'Fluchtweg zu schmal',
    matchedReply: 'Die Brandschutztür fehlt noch',
    assigneeUserId: null,
    createdAt: new Date('2026-10-02T00:00:00Z'),
  }

  it('defaults to the live statuses, maps the filters to the reader, and quotes the reply that matched', async () => {
    vi.mocked(searchAnnotationRows).mockResolvedValue({ rows: [annotation], total: 1 })

    const found = await searchAnnotations(
      reach(),
      ' brandschutz ',
      { assignedToMe: true, createdByMe: true },
      { filters: { documentTypes: ['submission_drawing'] }, citedBy: null, citing: null },
      { limit: 500, offset: 0 }
    )

    expect(searchAnnotationRows).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_me' }),
      {
        text: 'brandschutz',
        statuses: ['open', 'proposed'],
        kinds: null,
        assigneeUserId: 'user_me',
        createdBy: 'user_me',
        documents: { filters: { documentTypes: ['submission_drawing'] }, citedBy: null, citing: null },
      },
      { limit: 100, offset: 0 }
    )
    expect(found.hits[0]).toMatchObject({
      documentName: 'EG.pdf',
      excerpt: 'Die Brandschutztür fehlt noch',
      projectName: 'Wohnbau Hubergasse',
    })
  })

  it('quotes the body when it matched, and lists by filters alone without text', async () => {
    vi.mocked(searchAnnotationRows).mockResolvedValue({
      rows: [{ ...annotation, matchedReply: null }],
      total: 1,
    })
    const found = await searchAnnotations(
      reach(),
      null,
      { statuses: ['resolved'], kinds: ['defect'] },
      { filters: {}, citedBy: null, citing: null },
      { limit: 5, offset: 0 }
    )
    expect(vi.mocked(searchAnnotationRows).mock.calls[0][1]).toMatchObject({
      text: null,
      statuses: ['resolved'],
      kinds: ['defect'],
    })
    expect(found.hits[0].excerpt).toBe('Fluchtweg zu schmal')
  })
})
