import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import type { FileItem } from '../file-types'
import type { LinkedDocuments } from './use-linked-documents'
import { useDropMissingLink } from './use-drop-missing-link'

const replace = vi.fn()
let address = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/app/office-shelf',
  useSearchParams: () => address,
}))
const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }))

const linked = (missing: string[], missingName: string | null = null): LinkedDocuments => ({
  files: [],
  setFiles: () => undefined,
  settled: true,
  missing: new Set(missing),
  missingName,
})
const file = (id: string): FileItem => ({ id, filename: `${id}.pdf` }) as FileItem

describe('useDropMissingLink', () => {
  beforeEach(() => vi.clearAllMocks())

  it('says the linked document is not there and takes it and its page out of the address', () => {
    address = new URLSearchParams('doc=gone&page=3&folder=f-1')
    renderHook(() => useDropMissingLink(linked(['gone']), []))
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/Dokument|document/), { id: 'link-gone' })
    expect(replace).toHaveBeenCalledWith('/app/office-shelf?folder=f-1', { scroll: false })
  })

  it('says it for a model named in the address too', () => {
    address = new URLSearchParams('model=haus.ifc')
    renderHook(() => useDropMissingLink(linked([], 'haus.ifc'), []))
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/Modell|model/), { id: 'link-gone' })
    expect(replace).toHaveBeenCalledWith('/app/office-shelf', { scroll: false })
  })

  it('stays quiet about a document the reader had open and then deleted', () => {
    address = new URLSearchParams('doc=mine')
    const { rerender } = renderHook(({ missing, files }) => useDropMissingLink(linked(missing), files), {
      initialProps: { missing: [] as string[], files: [file('mine')] },
    })
    rerender({ missing: ['mine'], files: [] })
    expect(toastError).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })
})
