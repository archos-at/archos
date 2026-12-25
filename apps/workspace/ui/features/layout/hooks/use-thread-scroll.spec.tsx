import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useThreadFollow, useThreadScrollState } from './use-thread-scroll'

let resized: ResizeObserverCallback = () => undefined
const scrollTo = vi.fn()

function Thread({ live }: { live: boolean }) {
  const scroll = useThreadScrollState()
  useThreadFollow(scroll, {
    activeConversationId: 'c',
    listReady: true,
    isEmpty: false,
    isTargetPending: () => false,
    turnLiveRef: { current: live },
    stepsPhaseRef: { current: false },
    reducedMotionRef: { current: true },
  })
  return (
    <div ref={scroll.scrollContainerRef}>
      <div ref={scroll.contentRef} data-testid="content">
        <button type="button">undo</button>
      </div>
      <div ref={scroll.anchorSpacerRef} data-testid="end" />
    </div>
  )
}

async function growAfterPress(live: boolean, press: boolean) {
  const { getByRole, getByTestId } = render(<Thread live={live} />)
  const content = getByTestId('content')
  vi.spyOn(getByTestId('end'), 'getBoundingClientRect').mockReturnValue({ top: 900 } as DOMRect)
  if (press) fireEvent.pointerDown(getByRole('button'))
  await new Promise((resolve) => setTimeout(resolve, 200))
  act(() => resized([{ target: content, contentRect: { height: 900 } } as unknown as ResizeObserverEntry], {} as ResizeObserver))
  await new Promise((resolve) => setTimeout(resolve, 50))
  return scrollTo.mock.calls.length
}

beforeEach(() => {
  scrollTo.mockClear()
  Element.prototype.scrollTo = scrollTo as unknown as Element['scrollTo']
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        resized = callback
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('following a thread that grows', () => {
  it('goes along with what arrives', async () => {
    expect(await growAfterPress(false, false)).toBe(1)
  })

  it('stays where the reader pressed when the press itself made it grow', async () => {
    expect(await growAfterPress(false, true)).toBe(0)
  })

  it('still follows a running answer after a press', async () => {
    expect(await growAfterPress(true, true)).toBe(1)
  })
})

function Framed() {
  const scroll = useThreadScrollState()
  useThreadFollow(scroll, {
    activeConversationId: 'c',
    listReady: true,
    isEmpty: false,
    isTargetPending: () => false,
    turnLiveRef: { current: false },
    stepsPhaseRef: { current: false },
    reducedMotionRef: { current: true },
  })
  return (
    <div data-testid="column" style={{ ['--composer-h' as string]: '100px' }}>
      <div ref={scroll.scrollContainerRef} data-testid="list">
        <div ref={scroll.contentRef} />
        <div ref={scroll.anchorSpacerRef} data-testid="end" />
      </div>
    </div>
  )
}

async function barArrives(endTop: number) {
  const ownStyle = globalThis.getComputedStyle
  vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((element) =>
    element.getAttribute('data-testid') === 'list' ? (element.parentElement as HTMLElement).style : ownStyle(element)
  )
  const { getByTestId } = render(<Framed />)
  const column = getByTestId('column')
  vi.spyOn(getByTestId('list'), 'getBoundingClientRect').mockReturnValue({ bottom: 1000 } as DOMRect)
  vi.spyOn(getByTestId('end'), 'getBoundingClientRect').mockReturnValue({ top: endTop } as DOMRect)
  act(() => column.style.setProperty('--composer-h', '160px'))
  await new Promise((resolve) => setTimeout(resolve, 20))
  return scrollTo.mock.calls.map(([options]) => (options as ScrollToOptions).top)
}

describe('a bar that arrives above the message field', () => {
  it('keeps the end of the thread in view when the reader was there', async () => {
    expect(await barArrives(870)).toEqual([54])
  })

  it('leaves a reader who scrolled up where they are', async () => {
    expect(await barArrives(1200)).toEqual([])
  })
})
