import { describe, expect, it, vi } from 'vitest'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { folderActionEntries } from './folder-action-entries'

const LABELS = {
  open: 'Open',
  newInside: 'New folder',
  rename: 'Rename',
  move: 'Move',
  delete: 'Delete',
  allFiles: 'All files',
  readOnly: 'Read only',
  uploadInto: 'Upload here …',
}
const FOLDER = { id: 'f1', name: 'Pläne', parentId: null }
const base = { folder: FOLDER, labels: LABELS, onOpen: vi.fn(), onRename: vi.fn(), onDelete: vi.fn() }
const ids = (entries: readonly ActionMenuEntry[]) => entries.flatMap((entry) => (entry.type === 'item' ? [entry.id] : []))

describe('„Hierher hochladen“ in a folder’s menu', () => {
  it('is not offered on a folder the reader may only read, nor where the shelf takes no uploads', () => {
    expect(ids(folderActionEntries({ ...base, readOnly: true, onUploadInto: vi.fn() }))).not.toContain('upload-into')
    expect(ids(folderActionEntries(base))).not.toContain('upload-into')
  })
})
