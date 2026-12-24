// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { folderLayout, selectionLayout, subtreeOf, zipSegment, type ZipDocument, type ZipFolder } from './paths'

const folder = (id: string, name: string, parentId: string | null = null): ZipFolder => ({ id, name, parentId })
const doc = (id: string, filename: string, folderId: string | null, extra: Partial<ZipDocument> = {}): ZipDocument => ({
  id,
  filename,
  displayName: null,
  folderId,
  fileSize: 10,
  isPage: false,
  ...extra,
})

const FOLDERS = [folder('plans', 'Pläne'), folder('lp5', 'LP5', 'plans'), folder('empty', 'Leer', 'plans'), folder('other', 'Andere')]
const BY_ID = new Map(FOLDERS.map((entry) => [entry.id, entry]))

describe('folderLayout', () => {
  it('keeps the folder and its subfolders, empty ones too, under the folder’s own name', () => {
    const root = FOLDERS[0]
    const layout = folderLayout(root, subtreeOf('plans', FOLDERS), [doc('a', 'Grundriss.pdf', 'plans'), doc('b', 'Schnitt.pdf', 'lp5')], BY_ID)
    expect(layout.entries.map((entry) => entry.path)).toEqual(['Pläne/Grundriss.pdf', 'Pläne/LP5/Schnitt.pdf'])
    expect(layout.directories).toEqual(['Pläne', 'Pläne/LP5', 'Pläne/Leer'])
  })

  it('names a file by its display name and numbers a clash the way the shelf does', () => {
    const layout = folderLayout(
      FOLDERS[0],
      subtreeOf('plans', FOLDERS),
      [doc('a', 'a.pdf', 'plans', { displayName: 'Plan.pdf' }), doc('b', 'plan.pdf', 'plans'), doc('c', 'LP5', 'plans')],
      BY_ID
    )
    expect(layout.entries.map((entry) => entry.path)).toEqual(['Pläne/Plan.pdf', 'Pläne/plan 2.pdf', 'Pläne/LP5 2'])
  })
})

describe('a page in an archive', () => {
  const page = (id: string, filename: string, displayName: string | null = null): ZipDocument => doc(id, filename, 'plans', { displayName, isPage: true })

  it('is a PDF under its title, whatever it is stored as', () => {
    const layout = folderLayout(
      FOLDERS[0],
      subtreeOf('plans', FOLDERS),
      [page('a', 'Unbenannte Seite.md', 'Bemusterung'), page('b', 'Protokoll 3.12.md'), doc('c', 'Bemusterung.pdf', 'plans'), doc('d', 'Notiz.md', 'plans')],
      BY_ID
    )
    expect(layout.entries.map((entry) => entry.path)).toEqual(['Pläne/Bemusterung.pdf', 'Pläne/Protokoll 3.12.pdf', 'Pläne/Bemusterung 2.pdf', 'Pläne/Notiz.md'])
    expect(layout.entries.map((entry) => entry.isPage)).toEqual([true, true, false, false])
  })
})

describe('selectionLayout', () => {
  it('lays files of one folder flat', () => {
    const layout = selectionLayout([doc('a', 'x.pdf', 'lp5'), doc('b', 'y.pdf', 'lp5')], BY_ID)
    expect(layout.entries.map((entry) => entry.path)).toEqual(['x.pdf', 'y.pdf'])
  })

  it('keeps the folders below the deepest folder the selected files share', () => {
    const layout = selectionLayout([doc('a', 'x.pdf', 'plans'), doc('b', 'y.pdf', 'lp5'), doc('c', 'z.pdf', 'other')], BY_ID)
    expect(layout.entries.map((entry) => entry.path)).toEqual(['Pläne/x.pdf', 'Pläne/LP5/y.pdf', 'Andere/z.pdf'])
  })

  it('puts a selected folder in as a folder of its own, beside the selected files of its level, empty subfolders too', () => {
    const subtree = subtreeOf('plans', FOLDERS)
    const layout = selectionLayout([doc('a', 'x.pdf', 'lp5'), doc('c', 'z.pdf', null)], BY_ID, subtree)
    expect(layout.entries.map((entry) => entry.path)).toEqual(['Pläne/LP5/x.pdf', 'z.pdf'])
    expect(layout.directories).toEqual(['Pläne', 'Pläne/LP5', 'Pläne/Leer'])
  })
})

describe('zipSegment', () => {
  it('keeps a name from leaving its folder', () => {
    expect(zipSegment('../a/b\\c')).toBe('.._a_b_c')
    expect(zipSegment('..')).toBe('_..')
    expect(zipSegment('  ')).toBe('_')
  })
})
