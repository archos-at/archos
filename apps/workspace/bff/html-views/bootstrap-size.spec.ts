import { afterEach, describe, expect, it, vi } from 'vitest'
import { HTML_VIEW_BOOTSTRAP_SCRIPTS } from './bootstrap'
import { SIZE_CHANGED_METHOD } from './protocol'

const framed = (width: number, height: number) => {
  const postMessage = vi.fn()
  vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as unknown as Window)
  vi.spyOn(window, 'innerWidth', 'get').mockImplementation(() => width)
  vi.spyOn(document.documentElement, 'getBoundingClientRect').mockImplementation(
    () => ({ height }) as DOMRect
  )
  new Function(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent)()
  const sizes = () =>
    postMessage.mock.calls
      .map(([message]) => message as { method?: string; params?: { height?: number } })
      .filter((message) => message.method === SIZE_CHANGED_METHOD)
      .map((message) => message.params?.height)
  return {
    sizes,
    layOut: (nextWidth: number, nextHeight: number) => {
      width = nextWidth
      height = nextHeight
      window.dispatchEvent(new Event('load'))
    },
  }
}

afterEach(() => vi.restoreAllMocks())

describe('the size a view reports', () => {
  it('reports its content height once it has a width', () => {
    const view = framed(656, 150)
    view.layOut(656, 150)
    expect(view.sizes()).toEqual([150])
  })

  it('reports nothing while its frame has no width, so the host never keeps the height of a zero-width wrap', () => {
    const view = framed(656, 150)
    view.layOut(656, 150)
    view.layOut(0, 222)
    view.layOut(656, 150)
    expect(view.sizes()).toEqual([150])
  })
})
