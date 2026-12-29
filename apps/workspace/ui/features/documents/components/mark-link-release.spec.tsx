import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { mockFile } from './document-view/document-view.fixtures'
import { MarkLinkRelease } from './mark-link-release'

const nav = vi.hoisted(() => ({
  pathname: '/app/projects/proj-1/chat',
  params: new URLSearchParams(),
  replace: vi.fn<(href: string, options?: { scroll?: boolean }) => void>(),
}))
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
  useRouter: () => ({ push: vi.fn(), replace: nav.replace, back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.params,
}))

const show = () => act(() => useFilePreviewStore.setState({ file: mockFile, mode: 'peek', hidden: false }))
const shut = () => act(() => useFilePreviewStore.setState({ file: null }))

beforeEach(() => {
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false, context: {} })
  nav.pathname = '/app/projects/proj-1/chat'
  nav.params = new URLSearchParams('session=s-1&review=1&mark=ann-1')
  nav.replace.mockReset()
  steps.held = null
})

describe('the link to a mark beside the chat', () => {
  it('goes when the document beside the chat closes, and the conversation stays', () => {
    render(<MarkLinkRelease />)
    show()
    shut()
    expect(nav.replace).toHaveBeenCalledTimes(1)
    expect(nav.replace).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=s-1', { scroll: false })
  })

  it('goes when the document is put aside, as when it closes', () => {
    render(<MarkLinkRelease />)
    show()
    act(() => useFilePreviewStore.setState({ hidden: true }))
    expect(nav.replace).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=s-1', { scroll: false })
  })

  it('waits for a sheet’s Back step, which would otherwise bring the link back', () => {
    steps.held = []
    render(<MarkLinkRelease />)
    show()
    shut()
    expect(nav.replace).not.toHaveBeenCalled()
    for (const run of steps.held) run()
    expect(nav.replace).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=s-1', { scroll: false })
  })

  it('stays while the linked document is still on its way', () => {
    render(<MarkLinkRelease />)
    shut()
    expect(nav.replace).not.toHaveBeenCalled()
  })

  it('is left to Dateien, which closes its own document', () => {
    nav.pathname = '/app/projects/proj-1/files'
    nav.params = new URLSearchParams('doc=doc-1&review=1&mark=ann-1')
    render(<MarkLinkRelease />)
    show()
    shut()
    expect(nav.replace).not.toHaveBeenCalled()
  })
})
