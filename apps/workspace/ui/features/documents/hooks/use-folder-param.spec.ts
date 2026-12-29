import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import { useFolderParam } from './use-folder-param'

const router = { push: vi.fn(), replace: vi.fn() }
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/app/office-shelf',
  useSearchParams: () => new URLSearchParams('folder=gone&doc=d-1'),
}))

describe('useFolderParam', () => {
  it('replaces the entry, and keeps the open document, where the reader did not ask to move', () => {
    const { result } = renderHook(() => useFolderParam())
    result.current[1](null, { replace: true })
    expect(router.replace).toHaveBeenCalledWith('/app/office-shelf?doc=d-1', { scroll: false })
    expect(router.push).not.toHaveBeenCalled()
  })
})
