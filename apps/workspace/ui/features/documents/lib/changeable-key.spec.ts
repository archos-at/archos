// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { changeableKeyTest } from './changeable-key'

const folders = [
  { id: 'open', parentId: null },
  { id: 'locked', parentId: null },
  { id: 'inside-locked', parentId: 'locked' },
]
const files = [
  { id: 'in-open', folderId: 'open' },
  { id: 'in-locked', folderId: 'locked' },
  { id: 'at-root', folderId: null },
]
const mayWriteAt = (folderId: string | null) => folderId !== 'locked'

describe('changeableKeyTest', () => {
  const mayChange = changeableKeyTest(folders, files, mayWriteAt)

  it('lets a document change only where its folder may be written', () => {
    expect(mayChange('document:in-open')).toBe(true)
    expect(mayChange('document:at-root')).toBe(true)
    expect(mayChange('document:in-locked')).toBe(false)
  })

  it('lets a folder change only when it and the folder it lies in may be written', () => {
    expect(mayChange('folder:open')).toBe(true)
    expect(mayChange('folder:locked')).toBe(false)
    expect(mayChange('folder:inside-locked')).toBe(false)
  })

  it('leaves a document it does not know to the server to refuse', () => {
    expect(mayChange('document:unknown')).toBe(true)
  })
})
