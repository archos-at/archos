/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('@/lib/projects/service', () => ({ listChatProjectsAmong: vi.fn() }))
vi.mock('@/lib/file-server/service', () => ({ linkedFolders: vi.fn() }))
const gate = vi.hoisted(() => ({ beforeRead: vi.fn(async (): Promise<string | null> => null) }))
vi.mock('./read-gate', () => ({ readGateFor: () => gate, backendReadShape: (op: object) => op }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { linkedFolders } from '@/lib/file-server/service'
import { listChatProjectsAmong } from '@/lib/projects/service'
import type { AgentPrincipal } from './principal'
import { askedBeside, withServerBeside } from './server-beside'
import { linkedFolder } from './testing/office-server'

const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
const OTHER = '3f2b8c1e-5d47-4a90-8b6e-2c1d9e7f0a34'

const person = (over: object = {}) =>
  ({ credential: 'person', session: { userId: 'user_1', organizationId: 'org_1', featureFlags: ['file-server'] } as unknown as AuthorizedSession, ...over }) as unknown as AgentPrincipal

const answer = { content: [{ type: 'text' as const, text: 'No hits.' }], structuredContent: { sections: {} } }
const textOf = (result: { content: unknown[] }) => (result.content[0] as { text: string }).text

beforeEach(() => {
  vi.clearAllMocks()
  gate.beforeRead.mockResolvedValue(null)
  vi.mocked(listChatProjectsAmong).mockImplementation(async (_session, ids) => ids.map((id) => ({ id })) as never)
  vi.mocked(linkedFolders).mockResolvedValue([linkedFolder()])
})

describe('the office’s server, named beside an answer about the workspace', () => {
  it.each([
    ['workspace-search', { query: 'floor load', shelf: PROJECT }],
    ['knowledge-search', { query: 'floor load', projectId: PROJECT }],
    ['document-list', { q: 'floor', shelf: PROJECT }],
    ['files-browse', { how: 'grep', pattern: 'floor', projectId: PROJECT }],
    ['project-get', { id: PROJECT }],
  ])('names the linked folders of the project after %s', async (name, input) => {
    const shown = await withServerBeside(answer, askedBeside(person(), name, input))
    expect(textOf(shown)).toMatch(/^No hits\.\n\nNot searched here/)
    expect(textOf(shown)).toContain(linkedFolder().path)
    expect(shown.structuredContent).toEqual({ sections: {}, on_server: [linkedFolder()] })
  })

  it.each([
    ['another operation', 'document-update', { q: 'floor', projectId: PROJECT }],
    ['a search over every project', 'workspace-search', { query: 'floor' }],
    ['the office shelf', 'workspace-search', { query: 'floor', shelf: 'office_shelf' }],
    ['a search for conversations', 'workspace-search', { query: 'floor', kinds: ['conversation'], shelf: PROJECT }],
    ['a further page', 'workspace-search', { query: 'floor', cursor: 'next', shelf: PROJECT }],
    ['a question about the server itself', 'files-browse', { how: 'grep', pattern: 'floor', path: '/server/', projectId: PROJECT }],
    ['a folder of the project', 'files-browse', { how: 'grep', pattern: 'floor', path: '/project/Plans', projectId: PROJECT }],
  ])('leaves %s alone', async (_what, name, input) => {
    expect(await askedBeside(person(), name, input)).toEqual([])
    expect(linkedFolders).not.toHaveBeenCalled()
  })

  it('says nothing of a project the person may not ask about', async () => {
    vi.mocked(listChatProjectsAmong).mockResolvedValue([])
    expect(await askedBeside(person(), 'workspace-search', { query: 'floor', shelf: PROJECT })).toEqual([])
    expect(linkedFolders).not.toHaveBeenCalled()
  })

  it('names from a conversation only its own project, and only what its readers may see', async () => {
    const turn = person({ credential: 'turn', projectId: PROJECT })
    expect(await askedBeside(turn, 'workspace-search', { query: 'floor' })).toHaveLength(1)
    expect(await askedBeside(turn, 'workspace-search', { query: 'floor', shelf: OTHER })).toEqual([])
    expect(await askedBeside(person({ credential: 'turn', projectId: null }), 'workspace-search', { query: 'floor' })).toEqual([])
    gate.beforeRead.mockResolvedValue('Others read along.')
    expect(await askedBeside(turn, 'workspace-search', { query: 'floor' })).toEqual([])
  })

  it('never fails the answer it stands beside', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(linkedFolders).mockRejectedValue(new Error('no database'))
    expect(await withServerBeside(answer, askedBeside(person(), 'workspace-search', { query: 'floor', shelf: PROJECT }))).toBe(answer)
    said.mockRestore()
  })
})
