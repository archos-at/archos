import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'

const rows = vi.hoisted(() => ({ value: [] as unknown[], where: undefined as unknown }))
const activity = vi.hoisted(() => vi.fn())
const access = vi.hoisted(() => vi.fn())
vi.mock('@/lib/db', () => {
  const chain: Record<string, unknown> = {}
  for (const step of ['select', 'from', 'leftJoin', 'orderBy']) chain[step] = () => chain
  chain.where = (condition: unknown) => {
    rows.where = condition
    return chain
  }
  chain.limit = async () => rows.value
  return { getDb: () => chain }
})
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: access }))
vi.mock('@/lib/conversations/repository', () => ({ lastProjectActivityByUser: activity }))
vi.mock('./overview-reader', async () => {
  const { REVIEWER_READER } = await import('@/lib/documents/document-reader')
  return { projectOverviewReader: async () => ({ hiddenFolderIds: [], reader: REVIEWER_READER }) }
})

import { getProjectStarters, SUMMARY_FOLLOWS_WITHIN_MS } from './project-starters'

const PROJECT = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const session = { organizationId: 'org-1', userId: 'me' } as never
const file = (name: string, status: string, finding: string | null) => ({
  filename: `${name}.pdf`, displayName: null, status, finding, documentType: 'meeting_minutes', superseded: false, updatedAt: new Date(),
})

beforeEach(() => {
  rows.value = [file('Neu', 'processing', null), file('Protokoll', 'completed', ' Fassade in Lärche. ')]
  access.mockReset().mockResolvedValue({})
  activity.mockReset().mockResolvedValue({})
})

describe('what a project is asked first', () => {
  test('asks only about the read files, and says that another is being read', async () => {
    expect(await getProjectStarters(session, PROJECT)).toEqual({
      starters: [{ kind: 'decisions', documentName: 'Protokoll.pdf' }],
      reading: true,
    })
  })

  test('a file whose summary has not followed its text yet is still being read, for a while', async () => {
    const justRead = file('Gutachten', 'completed', null)
    rows.value = [justRead]
    expect(await getProjectStarters(session, PROJECT)).toEqual({ starters: [], reading: true })
    rows.value = [{ ...justRead, updatedAt: new Date(Date.now() - SUMMARY_FOLLOWS_WITHIN_MS) }]
    expect(await getProjectStarters(session, PROJECT)).toBeNull()
  })

  test('looks only at the active files of this project’s shelf, so an archived one is never asked about', async () => {
    await getProjectStarters(session, PROJECT)
    const { sql, params } = new PgDialect().sqlToQuery(rows.where as SQL)
    expect(sql).toContain('"lifecycle" = ')
    expect(params).toEqual(['org-1', 'project', PROJECT, 'active', 'personal'])
  })

  test('is gone once the person has written here, and absent when no file can be asked about', async () => {
    activity.mockResolvedValue({ [PROJECT]: '2026-12-08T00:00:00.000Z' })
    expect(await getProjectStarters(session, PROJECT)).toBeNull()
    activity.mockResolvedValue({})
    rows.value = [file('Kaputt', 'failed', null)]
    expect(await getProjectStarters(session, PROJECT)).toBeNull()
  })

  test('is closed to a person without access to the project', async () => {
    access.mockRejectedValue(new Error('denied'))
    await expect(getProjectStarters(session, PROJECT)).rejects.toThrow('denied')
    expect(activity).not.toHaveBeenCalled()
  })
})
