/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../files/declaration', () => ({ declareDocuments: vi.fn() }))
vi.mock('./version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), findPublishedVersion: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn().mockResolvedValue(new Map()) }))

import { makeDocument } from '@/test-utils/db-fixtures'
import { declareDocuments } from '../files/declaration'
import { filesDocument } from '../files/files-document.fixtures'
import { NAMESPACED_AGENT_PRODUCERS } from './agent-namespace'
import { version } from './lifecycle.fixtures'
import { AgentAuthoredDocumentNotIndexableError, redispatchPublishedVersion } from './version-ingest'
import { findPublishedVersion } from './version-repository'

const agentDocument = makeDocument({ id: 'doc_1', authoredBy: 'agent', authoredByProducer: NAMESPACED_AGENT_PRODUCERS[0] })

describe('redispatchPublishedVersion', () => {
  beforeEach(() => {
    vi.mocked(declareDocuments).mockReset()
    vi.mocked(findPublishedVersion).mockResolvedValue(version({ state: 'published' }))
  })

  it('declares the document again to be read, at the priority asked, and answers it pending', async () => {
    vi.mocked(declareDocuments).mockResolvedValue([filesDocument('doc_1', { state: 'queued' })])

    await expect(redispatchPublishedVersion('org_1', agentDocument, 'bulk')).resolves.toEqual({ status: 'pending' })
    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['doc_1'], { readAgain: true, priority: 'bulk' })
  })

  it('answers failed when the file service failed the document or was not asked', async () => {
    vi.mocked(declareDocuments).mockResolvedValueOnce([filesDocument('doc_1', { state: 'failed', reason: 'unreadable', read_again: false })])
    vi.mocked(declareDocuments).mockResolvedValueOnce([])

    await expect(redispatchPublishedVersion('org_1', agentDocument, 'normal')).resolves.toEqual({ status: 'failed' })
    await expect(redispatchPublishedVersion('org_1', agentDocument, 'normal')).resolves.toEqual({ status: 'failed' })
  })

  it('refuses a document no published version names, and declares nothing', async () => {
    vi.mocked(findPublishedVersion).mockResolvedValue(null)

    await expect(redispatchPublishedVersion('org_1', agentDocument, 'normal')).rejects.toBeInstanceOf(AgentAuthoredDocumentNotIndexableError)
    expect(declareDocuments).not.toHaveBeenCalled()
  })
})
