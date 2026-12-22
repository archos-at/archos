import { beforeEach, describe, expect, test, vi } from 'vitest'

const rows = vi.hoisted(() => ({ value: [] as unknown[] }))
const activity = vi.hoisted(() => vi.fn())
const access = vi.hoisted(() => vi.fn())
vi.mock('@/lib/db', () => {
  const chain: Record<string, unknown> = {}
  for (const step of ['select', 'from', 'leftJoin', 'where', 'orderBy']) chain[step] = () => chain
  chain.limit = async () => rows.value
  return { getDb: () => chain }
})
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: access }))
vi.mock('@/lib/conversations/repository', () => ({ lastProjectActivityByUser: activity }))
vi.mock('@/lib/documents/repository', () => ({ outsideHiddenFolders: () => [] }))
vi.mock('@/lib/documents/visibility', () => ({ documentVisibleTo: () => undefined }))
vi.mock('./overview-reader', () => ({ projectOverviewReader: async () => ({ hiddenFolderIds: [], reader: {} }) }))

import { getFirstFindings } from './first-findings'

const session = { organizationId: 'org-1', userId: 'me' } as never
const file = (id: string, status: string, finding: string | null) => ({
  id, filename: `${id}.pdf`, displayName: null, status, finding, documentType: 'meeting_minutes', superseded: false,
})

beforeEach(() => {
  rows.value = [file('Neu', 'processing', null), file('Protokoll', 'completed', ' Fassade in Lärche. ')]
  access.mockReset().mockResolvedValue({})
  activity.mockReset().mockResolvedValue({})
})

describe('the first findings of a project', () => {
  test('say what each file holds, or that it is being read, and ask only about the read ones', async () => {
    expect(await getFirstFindings(session, 'p1')).toEqual({
      projectId: 'p1',
      documents: [
        { id: 'Neu', name: 'Neu.pdf', finding: null, reading: true },
        { id: 'Protokoll', name: 'Protokoll.pdf', finding: 'Fassade in Lärche.', reading: false },
      ],
      starters: [{ kind: 'decisions', documentName: 'Protokoll.pdf' }],
    })
  })

  test('are gone once the person has written here, and absent without a file', async () => {
    activity.mockResolvedValue({ p1: '2026-12-08T00:00:00.000Z' })
    expect(await getFirstFindings(session, 'p1')).toBeNull()
    activity.mockResolvedValue({})
    rows.value = []
    expect(await getFirstFindings(session, 'p1')).toBeNull()
  })

  test('are closed to a person without access to the project', async () => {
    access.mockRejectedValue(new Error('denied'))
    await expect(getFirstFindings(session, 'p1')).rejects.toThrow('denied')
    expect(activity).not.toHaveBeenCalled()
  })
})
