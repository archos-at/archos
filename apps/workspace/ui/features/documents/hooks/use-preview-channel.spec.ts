import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import type { FileItem } from '../file-types'
import { useDocParamSync } from './use-preview-channel'

const replace = vi.fn()
const push = vi.fn()
const back = vi.fn()
let currentSearch = ''

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, back, refresh: vi.fn() }),
  usePathname: () => '/app/projects/p1/files',
  useSearchParams: () => new URLSearchParams(currentSearch),
}))

const FILE = { id: 'd1' } as FileItem
const SEARCH = '/app/search?q=REI&view=register'

function closeAfterLink(search: string): void {
  currentSearch = search
  const { rerender } = renderHook(
    ({ openId }: { openId: string | null }) =>
      useDocParamSync({ openId, files: [FILE], onUrlOpen: vi.fn(), onUrlClose: vi.fn() }),
    { initialProps: { openId: 'd1' as string | null } }
  )
  rerender({ openId: null })
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('closing a linked preview', () => {
  it('returns to the search the link came from', () => {
    closeAfterLink(`doc=d1&page=3&highlight=REI+90&back=${encodeURIComponent(SEARCH)}`)
    expect(replace).toHaveBeenCalledWith(SEARCH, { scroll: false })
  })

  it('stays on the shelf without back, dropping the place', () => {
    closeAfterLink('doc=d1&page=3&highlight=REI+90&folder=f1')
    expect(replace).toHaveBeenCalledWith('/app/projects/p1/files?folder=f1', { scroll: false })
  })

  it('never follows a back outside the app', () => {
    closeAfterLink(`doc=d1&back=${encodeURIComponent('//evil.example/app/search')}`)
    expect(replace).toHaveBeenCalledWith('/app/projects/p1/files', { scroll: false })
  })
})

describe('a link to a document the preview holds hidden', () => {
  it('shows it, so the page does not stay on the shelf with the document folded away', () => {
    currentSearch = 'doc=d1'
    const onUrlOpen = vi.fn()
    renderHook(() => useDocParamSync({ openId: 'd1', hidden: true, files: [FILE], onUrlOpen, onUrlClose: vi.fn() }))

    expect(onUrlOpen).toHaveBeenCalledWith('d1')
    expect(push).not.toHaveBeenCalled()
  })

  it('waits for the listing to hold it before showing it', () => {
    currentSearch = 'doc=d1'
    const onUrlOpen = vi.fn()
    const { rerender } = renderHook(
      ({ files }: { files: FileItem[] }) => useDocParamSync({ openId: 'd1', hidden: true, files, onUrlOpen, onUrlClose: vi.fn() }),
      { initialProps: { files: [] as FileItem[] } }
    )
    expect(onUrlOpen).not.toHaveBeenCalled()

    rerender({ files: [FILE] })
    expect(onUrlOpen).toHaveBeenCalledWith('d1')
  })

  it('leaves a document already shown alone', () => {
    currentSearch = 'doc=d1'
    const onUrlOpen = vi.fn()
    renderHook(() => useDocParamSync({ openId: 'd1', files: [FILE], onUrlOpen, onUrlClose: vi.fn() }))

    expect(onUrlOpen).not.toHaveBeenCalled()
  })
})
