import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ linkServerFolder: vi.fn(), listFoldersToLink: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', () => api)

import type { FoldersToLink } from '@/lib/file-server/wire'
import { ARCHIVE_FOLDERS, folderToLink, PROJECT_FOLDERS, SHARED_FOLDERS } from '../fixtures'
import { listGroups } from './use-folders-to-link'
import { linkAll } from './use-linking'

const answer = (path: string, folders: FoldersToLink['folders'], complete = true): FoldersToLink => ({ serverId: 's', serverName: 'SRV', path, folders, complete })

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

  it('shows an opened folder as it is', async () => {
    expect((await listGroups('Projekte', ask())).groups).toEqual([{ within: null, folders: PROJECT_FOLDERS }])
  })
})

describe('linking many folders', () => {
  beforeEach(() => vi.clearAllMocks())

  it('asks a few at a time, and one that fails holds up none of the others', async () => {
    let open = 0
    let most = 0
    api.linkServerFolder.mockImplementation(async (_project: string, { folder }: { folder: string }) => {
      most = Math.max(most, (open += 1))
      await new Promise((resolve) => setTimeout(resolve, 1))
      open -= 1
      if (folder.endsWith('7')) throw new Error('no')
      return { folders: [] }
    })
    const links = Array.from({ length: 20 }, (_, at) => ({ folder: folderToLink(`Projekte/${at}`).folder, project: { id: `p${at}`, name: `P${at}` } }))
    const { linked, failed } = await linkAll('server-1', links)
    expect(most).toBe(4)
    expect(failed.map(({ folder }) => folder)).toEqual(['Projekte/7', 'Projekte/17'])
    expect(linked).toHaveLength(18)
  })
})
