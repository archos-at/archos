// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { pageOfFolders } from './folder-route-handlers'

const folders = Array.from({ length: 5 }, (_, index) => ({ id: `f${index}` }))

describe('pageOfFolders', () => {
  it('answers every folder when no page is asked, as the folder tree needs', () => {
    expect(pageOfFolders(folders, {})).toEqual({ folders })
  })

  it('pages by limit and the cursor it answered', () => {
    const first = pageOfFolders(folders, { limit: 2 })
    expect(first).toEqual({ folders: folders.slice(0, 2), nextCursor: '2' })
    const last = pageOfFolders(folders, { limit: 2, cursor: '4' })
    expect(last).toEqual({ folders: folders.slice(4), nextCursor: null })
  })
})
