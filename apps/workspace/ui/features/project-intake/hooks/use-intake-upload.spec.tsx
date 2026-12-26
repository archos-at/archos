import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handOverDroppedFiles, takeDroppedFiles } from '@/features/documents/lib/dropped-file-handover'
import { useIntakeUpload } from './use-intake-upload'

const tree = vi.hoisted(() => ({ isFirstLoad: false, error: false, folders: [], load: vi.fn() }))
const handleUpload = vi.hoisted(() => vi.fn())
const shelfOptions = vi.hoisted(() => vi.fn())
vi.mock('@/features/documents/hooks/use-folder-tree', () => ({ useFolderTree: () => tree }))
vi.mock('@/features/documents', async () => ({
  useDocumentUpload: () => ({ uploadFiles: vi.fn() }),
  isFolderUpload: (await import('@/features/documents/lib/folder-upload-plan')).isFolderUpload,
}))
vi.mock('@/features/documents/hooks/use-shelf-upload', () => ({
  useShelfUpload: (options: unknown) => {
    shelfOptions(options)
    return { handleUpload, decision: {} }
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const file = new File(['%PDF'], 'EG.pdf')
const KEY = 'new-project:11111111-1111-4111-8111-111111111111'
const OTHER = 'new-project:22222222-2222-4222-8222-222222222222'
const options = { projectId: 'p1', collectionName: 'proj_1', onSettled: vi.fn() }

describe('useIntakeUpload', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tree.isFirstLoad = false
    tree.error = false
    takeDroppedFiles(KEY)
    takeDroppedFiles(OTHER)
  })

  it('files what was dropped on the create dialog once the folders are known', () => {
    handOverDroppedFiles(KEY, [file])
    renderHook(() => useIntakeUpload({ ...options, dropKey: KEY }))
    expect(handleUpload).toHaveBeenCalledWith([file])
    expect(takeDroppedFiles(KEY)).toEqual([])
  })

  it('hands on a whole folder dropped there, to be chosen from before anything is sent', () => {
    const plan = new File(['%PDF'], 'EG.pdf')
    Object.defineProperty(plan, 'webkitRelativePath', { value: 'Haus/EG.pdf' })
    handOverDroppedFiles(KEY, [plan])
    const { result } = renderHook(() => useIntakeUpload({ ...options, dropKey: KEY }))
    expect(result.current.droppedFolder).toEqual([plan])
    expect(handleUpload).not.toHaveBeenCalled()
  })

  it('waits for the folders: a dropped tree is planned against them', () => {
    tree.isFirstLoad = true
    handOverDroppedFiles(KEY, [file])
    renderHook(() => useIntakeUpload({ ...options, dropKey: KEY }))
    expect(handleUpload).not.toHaveBeenCalled()
    expect(takeDroppedFiles(KEY)).toEqual([file])
  })

  it('sends rather than holds for ever when the folders failed to load', () => {
    tree.error = true
    handOverDroppedFiles(KEY, [file])
    renderHook(() => useIntakeUpload({ ...options, dropKey: KEY }))
    expect(shelfOptions).toHaveBeenLastCalledWith(expect.objectContaining({ foldersReady: false, foldersSettled: true }))
    expect(handleUpload).toHaveBeenCalledWith([file])
  })

  it('leaves a drop held under another key alone: it is another project\'s', () => {
    handOverDroppedFiles(OTHER, [file])
    renderHook(() => useIntakeUpload({ ...options, dropKey: KEY }))
    expect(handleUpload).not.toHaveBeenCalled()
    expect(takeDroppedFiles(OTHER)).toEqual([file])
  })

  it('takes nothing without a key, even while a drop is held', () => {
    handOverDroppedFiles(KEY, [file])
    renderHook(() => useIntakeUpload({ ...options, dropKey: null }))
    expect(handleUpload).not.toHaveBeenCalled()
    expect(takeDroppedFiles(KEY)).toEqual([file])
  })

  it('sends only real files on', () => {
    const { result } = renderHook(() => useIntakeUpload({ ...options, dropKey: null }))
    result.current.send([])
    expect(handleUpload).not.toHaveBeenCalled()
    result.current.send([file])
    expect(handleUpload).toHaveBeenCalledWith([file], { info: undefined })
  })

  it('passes on what a drop could not read, even when it read nothing, so the reader is told', () => {
    const { result } = renderHook(() => useIntakeUpload({ ...options, dropKey: null }))
    const info = { truncated: false, unreadable: 2 }
    result.current.send([], info)
    expect(handleUpload).toHaveBeenCalledWith([], { info })
  })
})
