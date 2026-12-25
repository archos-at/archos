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

import { getProjectStarters } from './project-starters'
import { READING_ENDS_WITHIN_MS } from './project-starters-types'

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
  const stuck = <T extends object>(row: T) => ({ ...row, updatedAt: new Date(Date.now() - READING_ENDS_WITHIN_MS) })

  test('waits with every question while a file is being read, and asks without one that is stuck', async () => {
    expect(await getProjectStarters(session, PROJECT)).toEqual([])
    rows.value = [stuck(file('Neu', 'processing', null)), file('Protokoll', 'completed', 'Fassade in Lärche.')]
    expect(await getProjectStarters(session, PROJECT)).toEqual([{ kind: 'decisions', documentName: 'Protokoll.pdf' }])
  })

  test('asks at once when three questions are there, whatever is still being read', async () => {
    rows.value = [file('Neu', 'processing', null), ...['a', 'b', 'c'].map((name) => file(name, 'completed', 'Etwas.'))]
    expect(await getProjectStarters(session, PROJECT)).toHaveLength(3)
  })

  test('waits for a summary that follows the text, but not for ever', async () => {
    const justRead = file('Gutachten', 'completed', null)
    rows.value = [justRead]
    expect(await getProjectStarters(session, PROJECT)).toEqual([])
    rows.value = [stuck(justRead)]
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
