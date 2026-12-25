/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import {
  buildFolderPath,
  folderPathRefusal,
  normalizeFolderName,
  normalizeFolderPath,
  subtreeOf,
  validateFolderName,
} from './folders'

describe('folder utilities', () => {
  it('normalizes a user-supplied folder name', () => {
    expect(normalizeFolderName('  Fire Safety  ')).toBe('Fire Safety')
    expect(normalizeFolderName('Plans/Fire')).toBe('Plans Fire')
    expect(normalizeFolderName('A\\B')).toBe('A B')
    expect(normalizeFolderName('A\u0000B')).toBe('A B')
  })

  it('rejects unsafe folder names', () => {
    expect(validateFolderName('Plans')).toEqual({ ok: true, name: 'Plans' })
    expect(validateFolderName('')).toEqual({ ok: false, error: 'Folder name is required.' })
    expect(validateFolderName(' . ')).toEqual({ ok: false, error: 'Folder name is required.' })
    expect(validateFolderName('..')).toEqual({ ok: false, error: 'Folder name cannot be . or ...' })
    expect(validateFolderName('CON')).toEqual({ ok: false, error: 'Folder name is reserved.' })
  })

  it('says why a folder path is refused, by the same rule as one name', () => {
    const deep = (levels: number) => Array.from({ length: levels }, (_, index) => `d${index}`).join('/')
    expect(folderPathRefusal('')).toBeNull()
    expect(folderPathRefusal(deep(12))).toBeNull()
    expect(folderPathRefusal(deep(13))).toBe('too_deep')
    expect(folderPathRefusal('Plans/AUX/Fire')).toBe('reserved_name')
    expect(folderPathRefusal(`Plans/${'x'.repeat(120)}`)).toBeNull()
    expect(folderPathRefusal(`Plans/${'x'.repeat(121)}`)).toBe('name_too_long')
  })

  it('builds stable slash-separated paths from parent path and name', () => {
    expect(buildFolderPath(null, 'Plans')).toBe('Plans')
    expect(buildFolderPath('', 'Plans')).toBe('Plans')
    expect(buildFolderPath('Plans', 'Fire Safety')).toBe('Plans/Fire Safety')
    expect(buildFolderPath('/Plans//', 'Fire/Safety')).toBe('Plans/Fire Safety')
  })

  it('normalizes paths and removes traversal segments', () => {
    expect(normalizeFolderPath(' /Plans//Fire Safety/ ')).toBe('Plans/Fire Safety')
    expect(normalizeFolderPath('../Plans/./Fire')).toBe('Plans/Fire')
    expect(normalizeFolderPath('')).toBe('')
  })
})

describe('subtreeOf', () => {
  it('takes every folder below, at any depth, and nothing beside', () => {
    const folders = [
      { id: 'root', parentId: null },
      { id: 'fire', parentId: 'root' },
      { id: 'fire-old', parentId: 'fire' },
      { id: 'sound', parentId: 'root' },
      { id: 'letters', parentId: null },
    ]
    expect([...subtreeOf('fire', folders)].sort()).toEqual(['fire', 'fire-old'])
    expect(subtreeOf('root', folders).has('letters')).toBe(false)
  })
})
