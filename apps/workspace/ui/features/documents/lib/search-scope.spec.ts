// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { documentInFolderHref, filesUnderFolder, folderSubtreeIds } from './search-scope'

const FOLDERS = [
  { id: 'plans', parentId: null },
  { id: 'eg', parentId: 'plans' },
  { id: 'eg-west', parentId: 'eg' },
  { id: 'notices', parentId: null },
]

describe('a folder and its subfolders', () => {
  it('holds every folder below it, however deep, and none beside it', () => {
    expect([...folderSubtreeIds(FOLDERS, 'plans')].sort()).toEqual(['eg', 'eg-west', 'plans'])
  })

  it('keeps the files filed anywhere inside it', () => {
    const files = [
      { id: '1', folderId: 'eg-west' },
      { id: '2', folderId: 'notices' },
      { id: '3', folderId: null },
      { id: '4', folderId: 'plans' },
    ]
    expect(filesUnderFolder(files, FOLDERS, 'plans').map((file) => file.id)).toEqual(['1', '4'])
    expect(filesUnderFolder(files, FOLDERS, null)).toBe(files)
  })
})

describe('showing a found file in its folder', () => {
  it('opens its folder with the file open, and drops a page the address held for another', () => {
    const href = documentInFolderHref('/app/shelf', 'within=folder&doc=old&page=3', { id: 'd1', folderId: 'eg' })
    expect(href.startsWith('/app/shelf?')).toBe(true)
    expect(Object.fromEntries(new URLSearchParams(href.split('?')[1]))).toEqual({ within: 'folder', folder: 'eg', doc: 'd1' })
  })

  it('opens the root for a file filed in no folder', () => {
    expect(documentInFolderHref('/app/shelf', 'folder=eg', { id: 'd1', folderId: null })).toBe('/app/shelf?doc=d1')
  })
})
