import { describe, expect, it, vi } from 'vitest'

vi.mock('@/adapters/api/file-server-client', () => ({ listFoldersToLink: vi.fn() }))

import type { FoldersToLink } from '@/lib/file-server/wire'
import { ARCHIVE_FOLDERS, PROJECT_FOLDERS, SHARED_FOLDERS } from '../fixtures'
import { listGroups } from './use-folders-to-link'

const answer = (path: string, folders: FoldersToLink['folders'], missing: string[] = []): FoldersToLink => ({ serverId: 's', serverName: 'SRV', path, folders, files: [], missing, complete: true })

describe('the start of the list', () => {
  const ask = (failing?: string) => (path: string) =>
    path === failing ? Promise.reject(new Error('locked')) : Promise.resolve(answer(path, path === '' ? SHARED_FOLDERS : path === 'Projekte' ? PROJECT_FOLDERS : ARCHIVE_FOLDERS))

  it('opens every shared folder, so that the projects are there at once', async () => {
    const { groups, complete } = await listGroups('', ask())
    expect(groups.map(({ within, folders }) => [within?.name, folders.length])).toEqual([['Projekte', PROJECT_FOLDERS.length], ['Archiv', ARCHIVE_FOLDERS.length]])
    expect(complete).toBe(true)
  })

  it('keeps a shared folder that could not be opened, and says that something is missing', async () => {
    const { groups, complete } = await listGroups('', ask('Archiv'))
    expect(groups.map(({ within, folders }) => [within?.name ?? null, folders.map(({ name }) => name)[0]])).toEqual([[null, 'Archiv'], ['Projekte', PROJECT_FOLDERS[0].name]])
    expect(complete).toBe(false)
  })

  it('names what the program may not look into, wherever it lies', async () => {
    const answers = (path: string) => Promise.resolve(answer(path, path === '' ? SHARED_FOLDERS : path === 'Projekte' ? PROJECT_FOLDERS : ARCHIVE_FOLDERS, path === 'Archiv' ? ['Personal'] : []))
    expect(await listGroups('', answers)).toMatchObject({ missing: ['Personal'], complete: true })
  })

  it('shows an opened folder as it is', async () => {
    expect((await listGroups('Projekte', ask())).groups).toEqual([{ within: null, folders: PROJECT_FOLDERS }])
  })
})
