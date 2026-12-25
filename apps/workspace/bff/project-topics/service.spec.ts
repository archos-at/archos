/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  topics: [] as Array<{ id: string; name: string; definition: string | null; tags: string[] }>,
  visibleThreads: new Set<string>(),
  entryThreads: new Map<string, string>(),
  writer: true,
}))

vi.mock('@/lib/authz/folder-access', () => ({
  DOCUMENT_WRITE_PERMISSIONS: ['project:documents:write', 'project:edit'],
  getHiddenFolderIds: vi.fn(async () => []),
}))
vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn(async (_session: unknown, _project: string, permission: unknown) => {
    if (permission !== 'project:view' && !state.writer) throw new Error('forbidden')
    return { closed: false }
  }),
}))
vi.mock('@/lib/inbound-mail/access', () => ({ requireInboundMailEnabled: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined) }))
vi.mock('@/lib/mail-thread/repository', () => ({
  findVisibleThread: vi.fn(async (_project: string, threadId: string) => (state.visibleThreads.has(threadId) ? { id: threadId } : null)),
}))
vi.mock('@/lib/project-parties/party-book', () => ({
  loadPartyBook: vi.fn(async () => ({
    parties: [{ id: 'keller', name: 'IB Keller', role: { key: 'structural' } }],
    rules: [{ partyId: 'keller', kind: 'address', value: 't.keller@ib-keller.example' }],
  })),
  partyLabelView: vi.fn((party: { id: string; name: string }) => ({ id: party.id, name: party.name })),
}))
vi.mock('./repository', () => ({
  loadTopics: vi.fn(async () => state.topics),
  findTopic: vi.fn(async (_org: string, _project: string, topicId: string) => state.topics.find((topic) => topic.id === topicId) ?? null),
  insertTopic: vi.fn(async (_org: string, _project: string, _user: string, values: { name: string; definition: string | null; tags: string[] }) => {
    if (state.topics.some((topic) => topic.name.toLowerCase() === values.name.toLowerCase())) return null
    const row = { id: `topic-${state.topics.length + 1}`, ...values }
    state.topics.push(row)
    return row
  }),
  updateTopic: vi.fn(),
  deleteTopic: vi.fn(async () => true),
  mergeTopics: vi.fn(async () => null),
  splitTopic: vi.fn(async () => 'links-missing'),
  linkThread: vi.fn(async () => undefined),
  unlinkThread: vi.fn(async () => false),
  linkEntry: vi.fn(async () => undefined),
  unlinkEntry: vi.fn(async () => true),
  findEntryThread: vi.fn(async (_org: string, _project: string, entryId: string) => state.entryThreads.get(entryId) ?? null),
  findTopicMails: vi.fn(async () =>
    Array.from({ length: 4 }, (_, index) => ({
      entryId: `entry-${index}`,
      threadId: 'thread-statik',
      documentId: 'doc-statik',
      threadName: 'Träger DG',
      heading: `Mail ${index}`,
      senderName: null,
      senderAddress: 't.keller@ib-keller.example',
      authorName: null,
      authorAddress: index === 3 ? 'a.schulz@lra-musterkreis.example' : null,
      senderTrust: index === 2 ? 'external_unverified' : 'external_verified',
      sentAt: new Date(Date.UTC(2026, 9, 14 - index)),
      viaThread: index !== 1,
    })),
  ),
}))

import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { linkEntry, linkThread, splitTopic } from './repository'
import {
  addProjectTopic,
  getProjectTopic,
  getProjectTopics,
  linkTopicEntry,
  linkTopicThread,
  mergeProjectTopic,
  splitProjectTopic,
  unlinkTopicThread,
} from './service'

const SESSION = { organizationId: 'org-1', userId: 'user-1', email: 'pl@hartmann.example' } as AuthorizedSession
const PROJECT = 'project-1'

beforeEach(() => {
  vi.clearAllMocks()
  state.topics = [{ id: 'traeger', name: 'Träger DG – Lastannahme', definition: null, tags: ['DG'] }]
  state.visibleThreads = new Set(['thread-statik'])
  state.entryThreads = new Map([
    ['entry-statik', 'thread-statik'],
    ['entry-hidden', 'thread-hidden'],
  ])
  state.writer = true
})

const auditActions = () => vi.mocked(recordAuditEvent).mock.calls.map(([event]) => [event.action, event.metadata])

describe('project topics', () => {
  it('lists the topics and says whether the reader may change them', async () => {
    state.writer = false
    expect(await getProjectTopics(SESSION, PROJECT)).toEqual({ topics: state.topics, canEdit: false })
  })

  it('adds a topic with its tags once each, and refuses a name the project has in any case', async () => {
    const added = await addProjectTopic(SESSION, PROJECT, { name: 'Stellplätze', definition: 'Wie viele Stellplätze die Tiefgarage braucht.', tags: ['TG', 'tg', ' UG '] })
    expect(added).toEqual({ id: 'topic-2', name: 'Stellplätze', definition: 'Wie viele Stellplätze die Tiefgarage braucht.', tags: ['TG', 'UG'] })
    expect(auditActions()).toEqual([['project.topic.added', { topicId: 'topic-2' }]])
    await expect(addProjectTopic(SESSION, PROJECT, { name: 'träger dg – lastannahme', tags: [] })).rejects.toMatchObject({
      details: { reason: 'topic-name-taken' },
    })
  })

  it('refuses a change by a reader who may not write', async () => {
    state.writer = false
    await expect(addProjectTopic(SESSION, PROJECT, { name: 'Neu', tags: [] })).rejects.toThrow('forbidden')
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('puts a visible thread under a topic, and only a visible one', async () => {
    await linkTopicThread(SESSION, PROJECT, 'traeger', 'thread-statik')
    expect(linkThread).toHaveBeenCalledWith({ organizationId: 'org-1', projectId: PROJECT, topicId: 'traeger' }, 'thread-statik', 'user-1')
    expect(auditActions()).toEqual([['project.topic.thread_linked', { topicId: 'traeger', threadId: 'thread-statik' }]])

    await expect(linkTopicThread(SESSION, PROJECT, 'traeger', 'thread-hidden')).rejects.toBeInstanceOf(NotFoundError)
    await expect(linkTopicThread(SESSION, PROJECT, 'gone', 'thread-statik')).rejects.toBeInstanceOf(NotFoundError)
    expect(linkThread).toHaveBeenCalledTimes(1)
  })

  it('puts a single mail under a topic through its visible thread', async () => {
    await linkTopicEntry(SESSION, PROJECT, 'traeger', 'entry-statik')
    expect(linkEntry).toHaveBeenCalledTimes(1)
    expect(auditActions()).toEqual([['project.topic.mail_linked', { topicId: 'traeger', threadId: 'thread-statik', entryId: 'entry-statik' }]])
    await expect(linkTopicEntry(SESSION, PROJECT, 'traeger', 'entry-hidden')).rejects.toBeInstanceOf(NotFoundError)
    await expect(linkTopicEntry(SESSION, PROJECT, 'traeger', 'entry-unknown')).rejects.toBeInstanceOf(NotFoundError)
    expect(linkEntry).toHaveBeenCalledTimes(1)
  })

  it('says so when the thread to take is not under the topic', async () => {
    await expect(unlinkTopicThread(SESSION, PROJECT, 'traeger', 'thread-statik')).rejects.toBeInstanceOf(NotFoundError)
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses to merge a topic into itself, and a gone topic', async () => {
    await expect(mergeProjectTopic(SESSION, PROJECT, 'traeger', { into: 'traeger' })).rejects.toBeInstanceOf(BadRequestError)
    await expect(mergeProjectTopic(SESSION, PROJECT, 'traeger', { into: 'gone' })).rejects.toBeInstanceOf(NotFoundError)
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses a split whose mail is not under the topic, and audits one that worked', async () => {
    const body = { name: 'Stellplätze', tags: [], threadIds: ['thread-behoerde'], entryIds: [] }
    await expect(splitProjectTopic(SESSION, PROJECT, 'traeger', body)).rejects.toBeInstanceOf(ConflictError)
    vi.mocked(splitTopic).mockResolvedValueOnce({ id: 'stellplaetze', name: 'Stellplätze', definition: null, tags: [] } as never)
    expect((await splitProjectTopic(SESSION, PROJECT, 'traeger', body)).id).toBe('stellplaetze')
    expect(auditActions()).toEqual([['project.topic.split', { topicId: 'traeger', newTopicId: 'stellplaetze', threads: 1, mails: 0 }]])
  })

  it('shows the topic’s mails oldest first, each saying whether its thread carries it', async () => {
    const page = await getProjectTopic(SESSION, PROJECT, 'traeger')
    expect(page.mails.map((mail) => [mail.entryId, mail.via])).toEqual([
      ['entry-3', 'thread'],
      ['entry-2', 'thread'],
      ['entry-1', 'mail'],
      ['entry-0', 'thread'],
    ])
    expect(page.mails.map((mail) => mail.sender).slice(0, 2)).toEqual(['a.schulz@lra-musterkreis.example', 't.keller@ib-keller.example'])
    expect(page.mails.map((mail) => mail.party?.name ?? null)).toEqual([null, null, 'IB Keller', 'IB Keller'])
    expect(page.truncated).toBe(false)
    await expect(getProjectTopic(SESSION, PROJECT, 'gone')).rejects.toBeInstanceOf(NotFoundError)
  })
})
