/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const counted = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }))

vi.mock('@/lib/files/client', () => ({ files: { usage: vi.fn() } }))
vi.mock('@/lib/db', () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ groupBy: async () => counted.rows }) }),
    execute: async () => counted.rows,
  }),
}))
vi.mock('@/lib/db/tenant-context', () => ({
  withTenant: (_context: unknown, work: () => unknown) => work(),
  withPlatformAccess: (_why: string, work: () => unknown) => work(),
}))

import { files } from '@/lib/files/client'
import { aggregateStorageUsage, countDocumentsByOrganization, scopeOfHome, sumStorageBytes } from './repository'

const stored = (homes: Array<{ home: string; bytes: number; files: number }>) =>
  vi.mocked(files.usage).mockResolvedValue({ bytes: homes.reduce((sum, home) => sum + home.bytes, 0), homes })

beforeEach(() => {
  vi.clearAllMocks()
  counted.rows = []
})

describe('scopeOfHome', () => {
  it('names the shelf a home belongs to, and none for a home that holds no documents', () => {
    expect(scopeOfHome('project.p1')).toBe('project')
    expect(scopeOfHome('chat.c1')).toBe('session')
    expect(scopeOfHome('personal.user_1')).toBe('personal')
    expect(scopeOfHome('office')).toBe('office_shelf')
    expect(scopeOfHome('feedback')).toBeNull()
  })
})

describe('aggregateStorageUsage', () => {
  it('takes the bytes of every shelf from the file service, home by home', async () => {
    stored([
      { home: 'project.p1', bytes: 100, files: 2 },
      { home: 'project.p2', bytes: 40, files: 1 },
      { home: 'chat.c1', bytes: 7, files: 1 },
      { home: 'office', bytes: 3, files: 1 },
    ])
    counted.rows = [
      { scope: 'project', documents: '2' },
      { scope: 'session', documents: '1' },
    ]

    const usage = await aggregateStorageUsage('org-1')

    expect(files.usage).toHaveBeenCalledWith('org-1')
    expect(usage.project).toEqual({ bytes: 140, documents: 2 })
    expect(usage.session).toEqual({ bytes: 7, documents: 1 })
    expect(usage.office_shelf).toEqual({ bytes: 3, documents: 0 })
    expect(usage.personal).toEqual({ bytes: 0, documents: 0 })
  })

  it('counts what belongs to no shelf in the total, because the quota counts it', async () => {
    stored([
      { home: 'project.p1', bytes: 100, files: 1 },
      { home: 'feedback', bytes: 25, files: 4 },
    ])
    counted.rows = [{ scope: 'project', documents: '1' }]

    const usage = await aggregateStorageUsage('org-1')

    expect(usage.total).toEqual({ bytes: 125, documents: 1 })
  })
})

describe('sumStorageBytes', () => {
  it('is the number the file service enforces the limit against', async () => {
    stored([{ home: 'project.p1', bytes: 512, files: 1 }])

    await expect(sumStorageBytes('org-1')).resolves.toBe(512)
  })
})

describe('countDocumentsByOrganization', () => {
  it('coerces the counts the database returns as text', async () => {
    counted.rows = [
      { organizationId: 'org-1', documents: '12' },
      { organizationId: 'org-2', documents: '0' },
    ]

    expect(await countDocumentsByOrganization()).toEqual(new Map([['org-1', 12], ['org-2', 0]]))
  })
})
