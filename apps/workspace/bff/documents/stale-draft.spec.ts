/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./version-repository', () => ({ latestRoundOf: vi.fn().mockResolvedValue(null), latestRoundsFor: vi.fn().mockResolvedValue(new Map()), lastRefusalOf: vi.fn().mockResolvedValue(null), findDocumentVersion: vi.fn() }))
vi.mock('./restore-version', () => ({ olderRestoredTitleBlock: vi.fn() }))
vi.mock('./older-revision', () => ({
  OlderTitleBlockError: class OlderTitleBlockError extends Error {
    constructor(readonly older: unknown) {
      super('older_title_block')
    }
  },
}))

import { makeDocument } from '@/test-utils/db-fixtures'
import { session, version } from './lifecycle.fixtures'
import { findDocumentVersionTransition } from './lifecycle-transitions'
import { olderRestoredTitleBlock } from './restore-version'
import { assertDraftMayBecomeCurrent, behindOf, StaleDraftError } from './stale-draft'
import { findDocumentVersion } from './version-repository'

const V3 = version({ id: 'ver_3', versionNumber: 3, state: 'superseded' })
const V4 = version({ id: 'ver_4', versionNumber: 4, state: 'published', publishedBy: 'user_anna', publishedAt: new Date('2026-12-01T00:00:00Z') })
const DRAFT_FROM_V3 = version({ id: 'ver_5', versionNumber: 5, state: 'draft', baseVersionId: 'ver_3' })
const documentAtV4 = makeDocument({ id: 'doc_1', projectId: 'proj_1', publishedVersionId: 'ver_4' })
const FILE = findDocumentVersionTransition('draft', 'none', 'file')!
const APPROVE = findDocumentVersionTransition('draft', 'open', 'approve')!
const SUBMIT = findDocumentVersionTransition('draft', 'none', 'submit')!

beforeEach(() => {
  vi.mocked(findDocumentVersion).mockImplementation(async (id: string) => ({ ver_3: V3, ver_4: V4 })[id as 'ver_3'] ?? null)
  vi.mocked(olderRestoredTitleBlock).mockResolvedValue(null)
})

describe('a draft forked from v3 after v4 was uploaded', () => {
  for (const [name, transition] of [['file', FILE], ['approve', APPROVE]] as const) {
    it(`refuses ${name} with 409 stale_draft, naming both versions and what to compare`, async () => {
      const refusal = await assertDraftMayBecomeCurrent(session, documentAtV4, DRAFT_FROM_V3, transition, {}).catch((error) => error)
      expect(refusal).toBeInstanceOf(StaleDraftError)
      expect(refusal.status).toBe(409)
      expect(refusal.stale).toMatchObject({
        reason: 'stale_draft',
        draft: { versionId: 'ver_5', versionNumber: 5 },
        base: { versionId: 'ver_3', versionNumber: 3 },
        current: { versionId: 'ver_4', versionNumber: 4, publishedBy: 'user_anna' },
        compare: { from: 'ver_3', to: 'ver_4' },
      })
    })
  }

  it('lets a person’s overNewer: accept move the base to v4 and expect v4 to still be current', async () => {
    await expect(
      assertDraftMayBecomeCurrent(session, documentAtV4, DRAFT_FROM_V3, FILE, { overNewer: 'accept' }),
    ).resolves.toEqual({ baseVersionId: 'ver_4', expectedCurrentVersionId: 'ver_4' })
  })

  it('ignores an accept the agent sends: only a person lets a draft go over a newer version', async () => {
    await expect(
      assertDraftMayBecomeCurrent(session, documentAtV4, DRAFT_FROM_V3, FILE, { overNewer: 'accept', actingHuman: false }),
    ).rejects.toBeInstanceOf(StaleDraftError)
  })

  it('never refuses submit for staleness', async () => {
    await expect(assertDraftMayBecomeCurrent(session, documentAtV4, DRAFT_FROM_V3, SUBMIT, {})).resolves.toEqual({})
  })

  it('pins the current version it checked, so a v4 uploaded meanwhile is not silently superseded', async () => {
    const draftFromV4 = version({ id: 'ver_5', versionNumber: 5, state: 'draft', baseVersionId: 'ver_4' })
    await expect(assertDraftMayBecomeCurrent(session, documentAtV4, draftFromV4, FILE, {})).resolves.toEqual({
      expectedCurrentVersionId: 'ver_4',
    })
  })
})

describe('a restored draft', () => {
  const restored = version({ id: 'ver_5', versionNumber: 5, state: 'draft', baseVersionId: 'ver_4', restoredFromVersionId: 'ver_3' })

  it('runs the older-title-block check before it becomes current, and a person’s overOlder: accept passes it', async () => {
    vi.mocked(olderRestoredTitleBlock).mockResolvedValue({ reason: 'older_title_block' } as never)
    await expect(assertDraftMayBecomeCurrent(session, documentAtV4, restored, FILE, {})).rejects.toThrow('older_title_block')
    await expect(
      assertDraftMayBecomeCurrent(session, documentAtV4, restored, FILE, { overOlder: 'accept' }),
    ).resolves.toEqual({ expectedCurrentVersionId: 'ver_4' })
  })
})

describe('behindOf, the note the version list shows on a stale draft', () => {
  const numbers: Record<string, number> = { ver_3: 3, ver_4: 4 }
  const numberOf = (id: string) => numbers[id] ?? null

  it('says which version the draft rests on and which is newer', () => {
    expect(behindOf(DRAFT_FROM_V3, 'ver_4', numberOf)).toEqual({ baseVersionNumber: 3, currentVersionId: 'ver_4', currentVersionNumber: 4 })
  })

  it('says nothing for a draft on the current version, or for a version that is not open', () => {
    expect(behindOf({ state: 'draft', baseVersionId: 'ver_4' }, 'ver_4', numberOf)).toBeNull()
    expect(behindOf({ state: 'superseded', baseVersionId: 'ver_3' }, 'ver_4', numberOf)).toBeNull()
  })
})
