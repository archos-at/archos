import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({ listOpenProjectNames: vi.fn() }))
vi.mock('./service', () => ({ projectsHolding: vi.fn() }))
vi.mock('@/lib/documents/folder-path', () => ({ resolveShelfFolderPath: vi.fn() }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { resolveShelfFolderPath } from '@/lib/documents/folder-path'
import { mayBelongTo } from './belongs-elsewhere'
import { listOpenProjectNames } from './repository'
import { projectsHolding } from './service'

const session = { userId: 'user-1', organizationId: 'org-1' } as AuthorizedSession
const PROJECTS = [
  { id: 'here', name: '2023_014 Mühlfeldgasse', status: 'active' as const },
  { id: 'linden', name: '2024_017 Lindengasse 12', status: 'active' as const },
]
const arrived = (over: Partial<Parameters<typeof mayBelongTo>[1]> = {}) => mayBelongTo(session, { projectId: 'here', folderId: null, name: '2024_017_EG.pdf', originPath: null, ...over })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listOpenProjectNames).mockResolvedValue(PROJECTS)
  vi.mocked(projectsHolding).mockImplementation(async (_, projects) => [...projects])
})

describe('the project an upload seems to be meant for', () => {
  it('is the one whose number the name or the uploaded folder begins with', async () => {
    const linden = { projectId: 'linden', projectName: '2024_017 Lindengasse 12' }
    expect(await arrived()).toEqual(linden)
    expect(await arrived({ name: 'EG.pdf', originPath: '2024_017 Lindengasse/Pläne/EG.pdf' })).toEqual(linden)
    expect(listOpenProjectNames).toHaveBeenCalledWith('org-1')
  })

  it('is never one this person may not file in', async () => {
    vi.mocked(projectsHolding).mockResolvedValue([])
    expect(await arrived()).toBeNull()
    expect(projectsHolding).toHaveBeenCalledWith(session, [PROJECTS[1]], ['project:documents:write'])
  })

  it('is nobody where the person filed it into a folder for that project', async () => {
    vi.mocked(resolveShelfFolderPath).mockResolvedValue('Referenzen/2024_017 Lindengasse')
    expect(await arrived({ folderId: 'folder' })).toBeNull()
  })

  it('costs no question for a file without a number', async () => {
    expect(await arrived({ name: 'S-101_EG.pdf' })).toBeNull()
    expect(listOpenProjectNames).not.toHaveBeenCalled()
  })
})
