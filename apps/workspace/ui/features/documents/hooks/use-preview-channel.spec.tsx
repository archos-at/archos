import { afterEach, describe, expect, it, vi } from 'vitest'
import { Activity } from 'react'
import { render, renderHook } from '@/test-utils'
import type { FileItem } from '../file-types'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { useDocParamSync } from './use-preview-channel'

const replace = vi.fn()
const push = vi.fn()
const back = vi.fn()
let currentSearch = ''

const steps = vi.hoisted(() => ({ held: null as (() => void)[] | null }))
vi.mock('@/shared/navigation/layer-steps', () => ({
  openLayer: () => () => {},
  afterLayerSteps: (run: () => void) => {
    if (steps.held) steps.held.push(run)
    else run()
    return () => {}
  },
}))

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
      useDocParamSync({ openId, parkedId: null, files: [FILE], onUrlOpen: vi.fn(), onUrlShow: vi.fn(), onUrlClose: vi.fn() }),
    { initialProps: { openId: 'd1' as string | null } }
  )
  rerender({ openId: null })
}

afterEach(() => {
  vi.clearAllMocks()
  steps.held = null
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

  it('waits for a sheet’s Back step, which would otherwise bring the document’s address back', () => {
    steps.held = []
    closeAfterLink('doc=d1&folder=f1')
    expect(replace).not.toHaveBeenCalled()
    for (const run of steps.held) run()
    expect(replace).toHaveBeenCalledWith('/app/projects/p1/files?folder=f1', { scroll: false })
  })

  it('never follows a back outside the app', () => {
    closeAfterLink(`doc=d1&back=${encodeURIComponent('//evil.example/app/search')}`)
    expect(replace).toHaveBeenCalledWith('/app/projects/p1/files', { scroll: false })
  })
})

describe('a document a chat holds parked', () => {
  it('is shown from what the preview holds when a link names it, never reopened from the listing’s older row', () => {
    currentSearch = 'doc=d1'
    const onUrlOpen = vi.fn()
    const onUrlShow = vi.fn()
    renderHook(() => useDocParamSync({ openId: null, parkedId: 'd1', files: [FILE], onUrlOpen, onUrlShow, onUrlClose: vi.fn() }))

    expect(onUrlShow).toHaveBeenCalledTimes(1)
    expect(onUrlOpen).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('stays parked when the Ablage is entered without naming it, and the URL is left alone', () => {
    currentSearch = 'folder=f1'
    const onUrlShow = vi.fn()
    renderHook(() => useDocParamSync({ openId: null, parkedId: 'd1', files: [FILE], onUrlOpen: vi.fn(), onUrlShow, onUrlClose: vi.fn() }))

    expect(onUrlShow).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })

  it('is shown when Next brings back the page it kept hidden, though the URL is the one the page had', () => {
    currentSearch = 'doc=d1'
    const onUrlShow = vi.fn()
    const Probe = ({ openId, parkedId }: { openId: string | null; parkedId: string | null }) => {
      useDocParamSync({ openId, parkedId, files: [FILE], onUrlOpen: vi.fn(), onUrlShow, onUrlClose: vi.fn() })
      return null
    }
    const page = (mode: 'visible' | 'hidden', openId: string | null, parkedId: string | null) => (
      <Activity mode={mode}>
        <Probe openId={openId} parkedId={parkedId} />
      </Activity>
    )
    const view = render(page('visible', 'd1', null))
    view.rerender(page('hidden', 'd1', null))
    view.rerender(page('visible', null, 'd1'))

    expect(onUrlShow).toHaveBeenCalledTimes(1)
    expect(replace).not.toHaveBeenCalled()
    expect(back).not.toHaveBeenCalled()
  })

  it('leaves a document already shown alone', () => {
    currentSearch = 'doc=d1'
    const onUrlShow = vi.fn()
    renderHook(() => useDocParamSync({ openId: 'd1', parkedId: null, files: [FILE], onUrlOpen: vi.fn(), onUrlShow, onUrlClose: vi.fn() }))

    expect(onUrlShow).not.toHaveBeenCalled()
  })
})

describe('stepping from file to file', () => {
  const FILES = ['d1', 'd2', 'd3'].map((id) => ({ id }) as FileItem)
  const onUrlOpen = vi.fn()
  const renderAt = (openId: string | null) => {
    currentSearch = `doc=${openId}`
    return renderHook(
      (props: { openId: string | null }) =>
        useDocParamSync({ openId: props.openId, parkedId: null, files: FILES, onUrlOpen, onUrlShow: vi.fn(), onUrlClose: vi.fn() }),
      { initialProps: { openId } }
    )
  }
  const step = (id: string) => useFilePreviewStore.setState({ steppedTo: id })
  afterEach(() => useFilePreviewStore.setState({ steppedTo: null }))

  it('replaces the address, so Back leaves the document instead of walking every step again', () => {
    const { rerender } = renderAt('d1')
    step('d2')
    rerender({ openId: 'd2' })
    expect(replace).toHaveBeenCalledWith('/app/projects/p1/files?doc=d2', { scroll: false })
    expect(push).not.toHaveBeenCalled()
  })

  it('is not thrown back by the address of a step that arrives late', () => {
    const { rerender } = renderAt('d1')
    step('d2')
    rerender({ openId: 'd2' })
    step('d3')
    rerender({ openId: 'd3' })
    currentSearch = 'doc=d2'
    rerender({ openId: 'd3' })
    expect(onUrlOpen).not.toHaveBeenCalled()
  })

  it('stays closed when the address of the last step arrives after the close', () => {
    const { rerender } = renderAt('d1')
    step('d2')
    rerender({ openId: 'd2' })
    rerender({ openId: null })
    currentSearch = 'doc=d2'
    rerender({ openId: null })
    expect(onUrlOpen).not.toHaveBeenCalled()
  })
})
