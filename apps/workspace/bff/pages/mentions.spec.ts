/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/annotations/passage-marks', () => ({ keepPassageMarksCurrent: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({
  getTenantContext: () => ({}),
  withSystemReader: (_organizationId: string, _purpose: string, run: () => unknown) => run(),
}))
vi.mock('@/lib/documents/may-open', () => ({ mayOpenDocument: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('@/lib/documents/version-repository', () => ({ findDocumentVersion: vi.fn(), promoteVersionToPublished: vi.fn() }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => undefined) }))
vi.mock('@/lib/inbox/repository', () => ({ recipientsHoldingGroup: vi.fn() }))
vi.mock('@/lib/inbox/service', () => ({ emitInboxItems: vi.fn() }))
vi.mock('./repository', () => ({ listPagesToSettle: vi.fn(), listUntimedAgentEdits: vi.fn(async () => []), passScreening: vi.fn(), stopSettling: vi.fn() }))
vi.mock('./screening', () => ({ holdsOn: vi.fn() }))
vi.mock('./working-copy', () => ({ storedText: vi.fn(), readWorkingCopy: vi.fn() }))

import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { fileOf } from '@/lib/documents/file-of'
import { mayOpenDocument } from '@/lib/documents/may-open'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { findDocumentVersion, promoteVersionToPublished } from '@/lib/documents/version-repository'
import { recipientsHoldingGroup } from '@/lib/inbox/repository'
import { emitInboxItems } from '@/lib/inbox/service'
import type { PageStanding } from './page-wire'
import { listPagesToSettle } from './repository'
import { holdsOn } from './screening'
import { settleDraft, settleQuietPages } from './settle'
import { readWorkingCopy, storedText } from './working-copy'

const ANNA = ':person[Anna Weber]{user="user_anna"}'
const JAKOB = ':person[Jakob Holzer]{user="user_jakob"}'
const WRITER = ':person[Miriam Lang]{user="user_miriam"}'
const OUTSIDER = ':person[Olga Fern]{user="user_outside"}'

const by = { userId: 'user_miriam', email: null }
const page = {
  id: 'page-1',
  organizationId: 'org-1',
  projectId: 'proj-1',
  scope: 'project',
  displayName: 'Jour fixe',
  filename: 'jour-fixe.md',
} as Partial<Document> as Document
const version = (id: string, baseVersionId: string | null): DocumentVersion =>
  ({ id, documentId: page.id, organizationId: page.organizationId, fileId: `file-${id}`, contentHash: `hash-${id}`, baseVersionId, versionNumber: 2, state: 'draft' }) as Partial<DocumentVersion> as DocumentVersion

const before = version('before', null)
const draft = version('draft', before.id)
const promotedTo = (promoted: DocumentVersion) => ({ version: promoted }) as Awaited<ReturnType<typeof promoteVersionToPublished>>
const texts = new Map<string, string>()
const write = (into: DocumentVersion, text: string) => void texts.set(fileOf(into), text)

const settle = (after: string, base = '\n') => {
  write(before, base)
  write(draft, after)
  return settleDraft(page, draft, by)
}
const sweep = (standing: PageStanding, after: string) => {
  write(before, '\n')
  write(draft, after)
  vi.mocked(listPagesToSettle).mockResolvedValue([{ documentId: page.id, organizationId: page.organizationId, editedBy: by.userId }])
  vi.mocked(readWorkingCopy).mockImplementation((document, read) => read({ document, page: null, standing, published: before, draft, fileId: fileOf(draft), contentHash: '' }))
  return settleQuietPages()
}
const items = () => vi.mocked(emitInboxItems).mock.calls.flatMap(([emissions]) => [...emissions])
const told = () => items().map(({ recipientUserId }) => recipientUserId)

beforeEach(() => {
  vi.clearAllMocks()
  texts.clear()
  vi.mocked(storedText).mockImplementation(async (_organizationId, fileId) => {
    const text = texts.get(fileId)
    if (text === undefined) throw new Error('unreadable')
    return text
  })
  vi.mocked(holdsOn).mockResolvedValue([])
  vi.mocked(findDocumentInOrg).mockResolvedValue(page)
  vi.mocked(findDocumentVersion).mockResolvedValue(before)
  vi.mocked(promoteVersionToPublished).mockResolvedValue(promotedTo(draft))
  vi.mocked(mayOpenDocument).mockImplementation(async (_tenant, _page, people) => new Set(people.filter((id) => id !== 'user_outside')))
  vi.mocked(recipientsHoldingGroup).mockResolvedValue(new Set())
})

describe('who a settled page tells that it names them', () => {
  it('tells a person it names for the first time, with its title and the line', async () => {
    expect(await settle(`Die **Türbreite** prüft ${ANNA}.\n\nNochmals ${ANNA}.`)).toEqual({ settled: true })
    expect(items()).toEqual([
      {
        organizationId: 'org-1',
        recipientUserId: 'user_anna',
        type: 'document.mentioned',
        resourceType: 'document',
        resourceId: 'page-1',
        anchorId: 'draft',
        actorUserId: 'user_miriam',
        groupKey: 'document.mentioned:document:page-1:draft',
        payload: {
          subject: 'Jour fixe',
          excerpt: 'Die Türbreite prüft @Anna Weber.',
          mentions: [{ targetId: 'user_anna', display: 'Anna Weber' }],
        },
      },
    ])
  })

  it('tells both people one paragraph names', async () => {
    await settle(`${ANNA} und ${JAKOB} messen nach.`)
    expect(told()).toEqual(['user_anna', 'user_jakob'])
    expect(items()[1]?.payload).toMatchObject({ mentions: [{ targetId: 'user_anna' }, { targetId: 'user_jakob' }] })
  })

  it('tells nobody the version before already named, wherever they stand now', async () => {
    await settle(`Neu.\n\nJetzt ${ANNA} und ${JAKOB}.`, `Bisher ${ANNA}.`)
    expect(told()).toEqual(['user_jakob'])
  })

  it('tells everyone in the first version of a page', async () => {
    const first = version('first', null)
    write(first, `${ANNA}, ${JAKOB}`)
    vi.mocked(promoteVersionToPublished).mockResolvedValue(promotedTo(first))
    await settleDraft(page, first, by)
    expect(told()).toEqual(['user_anna', 'user_jakob'])
  })

  it('tells nobody when the writer names only themself, as present or for a task', async () => {
    expect(await settle(`Anwesend: ${WRITER}\n\n- [ ] ${WRITER} misst nach`)).toEqual({ settled: true })
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('leaves out the writer and whoever may not open the page', async () => {
    await settle(`${WRITER}, ${OUTSIDER}, ${ANNA}`)
    expect(mayOpenDocument).toHaveBeenCalledWith({ organizationId: 'org-1' }, page, ['user_outside', 'user_anna'])
    expect(told()).toEqual(['user_anna'])
  })

  it('takes a name in a code block for code', async () => {
    await settle(`\`\`\`\n${ANNA}\n\`\`\``)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })
})

describe('when a page tells them', () => {
  it('says nothing while the page is held', async () => {
    vi.mocked(holdsOn).mockResolvedValue([{ kind: 'iban' }] as Partial<Awaited<ReturnType<typeof holdsOn>>> as Awaited<ReturnType<typeof holdsOn>>)
    expect(await settle(ANNA)).toMatchObject({ settled: false })
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('says nothing for a version another run published first', async () => {
    vi.mocked(promoteVersionToPublished).mockResolvedValue(null)
    expect(await settle(ANNA)).toMatchObject({ settled: false })
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('tells nobody twice of the same version', async () => {
    vi.mocked(recipientsHoldingGroup).mockResolvedValue(new Set(['user_anna']))
    await settle(`${ANNA}, ${JAKOB}`)
    expect(recipientsHoldingGroup).toHaveBeenCalledWith('org-1', 'document.mentioned:document:page-1:draft', ['user_anna', 'user_jakob'])
    expect(told()).toEqual(['user_jakob'])
  })

  it.each(['typing', 'agent_edit'] as const)('tells them once a %s page has gone quiet, in the name of who wrote or asked for it', async (standing) => {
    expect(await sweep(standing, ANNA)).toMatchObject({ settled: 1 })
    expect(items()).toMatchObject([{ recipientUserId: 'user_anna', actorUserId: 'user_miriam' }])
  })

  it('leaves a draft someone keeps open, and one in review, to them', async () => {
    for (const standing of ['draft', 'in_review'] as const) expect(await sweep(standing, ANNA)).toMatchObject({ settled: 0, left: 1 })
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('says nothing to who was named in the text a person went back to', async () => {
    const wordsOfOld = version('old', null)
    const restored = { ...version('restored', before.id), restoredFromVersionId: wordsOfOld.id }
    write(wordsOfOld, `Bisher ${ANNA}.`)
    write(before, 'Ohne Namen.')
    write(restored, `Bisher ${ANNA}, neu ${JAKOB}.`)
    vi.mocked(findDocumentVersion).mockImplementation(async (id) => (id === wordsOfOld.id ? wordsOfOld : before))
    vi.mocked(promoteVersionToPublished).mockResolvedValue(promotedTo(restored))
    await settleDraft(page, restored, by)
    expect(told()).toEqual(['user_jakob'])
  })
})

describe('what telling them cannot do', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined))

  it('undo that the page settled', async () => {
    vi.mocked(emitInboxItems).mockRejectedValue(new Error('no database'))
    expect(await settle(ANNA)).toEqual({ settled: true })
  })

  it.each([
    ['is gone', () => vi.mocked(findDocumentVersion).mockResolvedValue(null)],
    ['cannot be read', () => vi.mocked(findDocumentVersion).mockResolvedValue({ ...before, fileId: 'lost' })],
  ])('call everyone new when the version before %s', async (_, lose) => {
    lose()
    expect(await settle(ANNA)).toEqual({ settled: true })
    expect(emitInboxItems).not.toHaveBeenCalled()
  })
})
