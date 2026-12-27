import { render, screen, fireEvent, waitFor } from '@/test-utils'
import { describe, test, expect, beforeEach, vi } from 'vitest'
import { Sidebar, SidebarProvider, SidebarRail } from './sidebar'
import { SIDEBAR_FOLD_MS } from './sidebar-fold'
import { SIDEBAR_BOOT_SCRIPT, SIDEBAR_WIDTH_MAX } from './sidebar-memory'

const mobile = vi.hoisted(() => ({ value: false }))
vi.mock('@/hooks/use-is-mobile', () => ({ useIsMobile: () => mobile.value }))

const WIDTH_KEY = 'sidebar.width'
const COLLAPSED_KEY = 'sidebar.collapsed'

function Fixture(): React.JSX.Element {
  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarRail />
      </Sidebar>
    </SidebarProvider>
  )
}

function rail(): HTMLElement {
  return screen.getByRole('separator', { name: 'Resize sidebar' })
}

function wrapper(): HTMLElement {
  return document.querySelector('[data-slot="sidebar-wrapper"]') as HTMLElement
}

function publishedWidth(): string {
  return wrapper().style.getPropertyValue('--sidebar-width')
}

function sidebarState(): string | null {
  return document.querySelector('[data-slot="sidebar"]')!.getAttribute('data-state')
}

function drag(from: number, to: number): void {
  fireEvent.pointerDown(rail(), { button: 0, clientX: from })
  fireEvent.pointerMove(window, { clientX: to })
  fireEvent.pointerUp(window, { clientX: to })
}

beforeEach(() => {
  window.localStorage.clear()
})

describe('SidebarRail - pointer', () => {
  test('drags the rail to a new width and publishes it', () => {
    render(<Fixture />)
    expect(publishedWidth()).toBe('272px')

    drag(272, 352)

    expect(publishedWidth()).toBe('352px')
  })

  test('persists the dragged width, so the next session opens at it', () => {
    render(<Fixture />)

    drag(272, 352)

    expect(window.localStorage.getItem(WIDTH_KEY)).toBe('352')
  })

  test('restores the persisted width on mount', () => {
    window.localStorage.setItem(WIDTH_KEY, '340')

    render(<Fixture />)

    expect(publishedWidth()).toBe('340px')
  })

  test('refuses a stored width that is not a usable number', () => {
    window.localStorage.setItem(WIDTH_KEY, 'wide-ish')

    render(<Fixture />)

    expect(publishedWidth()).toBe('272px')
  })

  test('treats a cleared key as no stored width, not as zero', () => {
    window.localStorage.setItem(WIDTH_KEY, '')

    render(<Fixture />)

    expect(publishedWidth()).toBe('272px')
  })

  test('clamps a stored width into the bounds', () => {
    window.localStorage.setItem(WIDTH_KEY, '9000')

    render(<Fixture />)

    expect(publishedWidth()).toBe('420px')
  })

  test('clamps the drag at both bounds', () => {
    render(<Fixture />)

    drag(272, 900)
    expect(publishedWidth()).toBe('420px')

    drag(420, 405)
    expect(publishedWidth()).toBe('405px')

    drag(405, 380)
    expect(publishedWidth()).toBe('380px')
  })

  test('collapses when the drag goes past the floor, keeping the width it had', () => {
    render(<Fixture />)
    drag(272, 300)

    fireEvent.pointerDown(rail(), { button: 0, clientX: 300 })
    fireEvent.pointerMove(window, { clientX: 120 })

    expect(sidebarState()).toBe('collapsed')

    fireEvent.pointerMove(window, { clientX: 260 })
    fireEvent.pointerUp(window, { clientX: 260 })

    expect(sidebarState()).toBe('expanded')
    expect(publishedWidth()).toBe('260px')
  })

  test('drags the collapsed rail back out from the icon column', () => {
    window.localStorage.setItem(COLLAPSED_KEY, 'true')
    render(<Fixture />)
    expect(sidebarState()).toBe('collapsed')

    fireEvent.pointerDown(rail(), { button: 0, clientX: 64 })
    fireEvent.pointerMove(window, { clientX: 300 })
    fireEvent.pointerUp(window, { clientX: 300 })

    expect(sidebarState()).toBe('expanded')
    expect(publishedWidth()).toBe('300px')
  })

  test('a press that does not travel is still the toggle', () => {
    render(<Fixture />)

    fireEvent.pointerDown(rail(), { button: 0, clientX: 272 })
    fireEvent.pointerMove(window, { clientX: 274 })
    fireEvent.pointerUp(window, { clientX: 274 })
    fireEvent.click(rail())

    expect(sidebarState()).toBe('collapsed')
    expect(publishedWidth()).toBe('272px')
  })

  test('a completed drag does not also toggle on the click that ends it', () => {
    render(<Fixture />)

    fireEvent.pointerDown(rail(), { button: 0, clientX: 272 })
    fireEvent.pointerMove(window, { clientX: 352 })
    fireEvent.pointerUp(window, { clientX: 352 })
    fireEvent.click(rail())

    expect(sidebarState()).toBe('expanded')
    expect(publishedWidth()).toBe('352px')
  })

  test('takes the next press after a drag that ended off the rail', () => {
    render(<Fixture />)
    drag(272, 120)
    expect(sidebarState()).toBe('collapsed')

    fireEvent.pointerDown(rail(), { button: 0, clientX: 64 })
    fireEvent.pointerUp(window, { clientX: 64 })
    fireEvent.click(rail())
    expect(sidebarState()).toBe('expanded')

    drag(272, 900)
    fireEvent.keyDown(rail(), { key: 'Enter' })
    fireEvent.click(rail())
    expect(sidebarState()).toBe('collapsed')
  })

  test('releases the cursor and the selection lock it takes for the drag', () => {
    render(<Fixture />)

    fireEvent.pointerDown(rail(), { button: 0, clientX: 272 })
    expect(document.body.style.cursor).toBe('col-resize')
    expect(document.body.style.userSelect).toBe('none')

    fireEvent.pointerUp(window, { clientX: 272 })

    expect(document.body.style.cursor).toBe('')
    expect(document.body.style.userSelect).toBe('')
  })
})

describe('SidebarRail - keyboard', () => {
  test('names both of the edge\'s moves, the right way round for where it is', () => {
    render(<Fixture />)
    expect(rail()).toHaveAttribute('title', 'Drag to resize, click to collapse')

    fireEvent.click(rail())

    expect(sidebarState()).toBe('collapsed')
    expect(rail()).toHaveAttribute('title', 'Drag or click to expand the sidebar')
  })

  test('is a tab stop that reports the width it controls', () => {
    render(<Fixture />)

    expect(rail()).toHaveAttribute('aria-valuenow', '272')
    expect(rail()).toHaveAttribute('aria-valuemin', '64')
    expect(rail()).toHaveAttribute('aria-valuemax', '420')
    expect(rail()).not.toHaveAttribute('tabindex')
  })

  test('arrows resize by a step, Shift by the coarse one', () => {
    render(<Fixture />)

    fireEvent.keyDown(rail(), { key: 'ArrowRight' })
    expect(publishedWidth()).toBe('288px')

    fireEvent.keyDown(rail(), { key: 'ArrowRight', shiftKey: true })
    expect(publishedWidth()).toBe('352px')

    fireEvent.keyDown(rail(), { key: 'ArrowLeft' })
    expect(publishedWidth()).toBe('336px')
    expect(window.localStorage.getItem(WIDTH_KEY)).toBe('336')
  })

  test('Home and End go to the bounds', () => {
    render(<Fixture />)

    fireEvent.keyDown(rail(), { key: 'End' })
    expect(publishedWidth()).toBe('420px')

    fireEvent.keyDown(rail(), { key: 'Home' })
    expect(publishedWidth()).toBe('200px')
  })

  test('one more shrink at the floor collapses, and a grow brings it back', () => {
    render(<Fixture />)

    fireEvent.keyDown(rail(), { key: 'Home' })
    expect(sidebarState()).toBe('expanded')

    fireEvent.keyDown(rail(), { key: 'ArrowLeft' })
    expect(sidebarState()).toBe('collapsed')
    expect(rail()).toHaveAttribute('aria-valuenow', '64')

    fireEvent.keyDown(rail(), { key: 'ArrowRight' })
    expect(sidebarState()).toBe('expanded')
    expect(publishedWidth()).toBe('200px')
  })

  test('leaves keys it does not own to the page', () => {
    render(<Fixture />)

    const event = fireEvent.keyDown(rail(), { key: 'PageDown' })

    expect(event).toBe(true)
    expect(publishedWidth()).toBe('272px')
  })
})

describe('the rail folds and unfolds as one movement', () => {
  const sidebar = () => document.querySelector('[data-slot="sidebar"]')!
  const drawnAsStrip = () => sidebar().getAttribute('data-collapsible') === 'icon'
  const glide = () => sidebar().getAttribute('data-glide')

  test('a folding rail keeps its wide drawing until it has closed, an unfolding one has it at once', async () => {
    render(<Fixture />)
    expect(glide()).toBeNull()

    fireEvent.click(rail())
    expect(sidebarState()).toBe('collapsed')
    expect(glide()).toBe('closing')
    expect(drawnAsStrip()).toBe(false)
    await waitFor(() => expect(drawnAsStrip()).toBe(true))
    await waitFor(() => expect(glide()).toBeNull())

    fireEvent.click(rail())
    expect(glide()).toBe('opening')
    expect(drawnAsStrip()).toBe(false)
    await waitFor(() => expect(glide()).toBeNull())
  })

  test('a rail left folded stands folded at once', () => {
    window.localStorage.setItem(COLLAPSED_KEY, 'true')
    render(<Fixture />)
    expect(drawnAsStrip()).toBe(true)
    expect(glide()).toBeNull()
  })

  test('the page beside it takes its width in one step and glides over with the rail’s edge', () => {
    const animate = vi.fn()
    const lefts = [272, 64]
    render(
      <div>
        <Fixture />
        <main />
      </div>
    )
    const main = document.querySelector('main')!
    main.animate = animate
    document.elementFromPoint = () => null
    vi.spyOn(main, 'getBoundingClientRect').mockImplementation(() => new DOMRect(lefts.shift(), 0, 800, 600))

    fireEvent.click(rail())

    expect(animate).toHaveBeenCalledExactlyOnceWith([{ translate: '208px 0' }, { translate: '0 0' }], expect.objectContaining({ duration: SIDEBAR_FOLD_MS }))
  })
})

describe('the boot script settles the rail before the first paint', () => {
  const boot = () => new Function(SIDEBAR_BOOT_SCRIPT)()
  const page = document.documentElement
  beforeEach(() => {
    page.removeAttribute('data-sidebar-folded')
    page.style.removeProperty('--sidebar-width-kept')
  })

  test.each([
    [{}, false, ''],
    [{ [COLLAPSED_KEY]: 'true' }, true, ''],
    [{ [WIDTH_KEY]: '310' }, false, '310px'],
    [{ [WIDTH_KEY]: '9000' }, false, `${SIDEBAR_WIDTH_MAX}px`],
    [{ [WIDTH_KEY]: 'wide' }, false, ''],
  ])('%o', (kept, folded, width) => {
    for (const [key, value] of Object.entries(kept)) window.localStorage.setItem(key, value)
    boot()
    expect(page.hasAttribute('data-sidebar-folded')).toBe(folded)
    expect(page.style.getPropertyValue('--sidebar-width-kept')).toBe(width)
  })
})

describe('useSidebar width', () => {
  test('a rail left collapsed still restores the dragged width', () => {
    window.localStorage.setItem(WIDTH_KEY, '408')
    window.localStorage.setItem(COLLAPSED_KEY, 'true')

    render(<Fixture />)

    expect(sidebarState()).toBe('collapsed')
    expect(publishedWidth()).toBe('408px')
  })
})

describe('Sidebar - on a phone', () => {
  test('renders nothing, so no unreachable drawer stays in the tree', () => {
    mobile.value = true
    try {
      const { container } = render(
        <SidebarProvider>
          <Sidebar>
            <nav>Chat</nav>
          </Sidebar>
        </SidebarProvider>
      )
      expect(container.querySelector('[data-slot="sidebar"]')).toBeNull()
      expect(screen.queryByText('Chat')).toBeNull()
    } finally {
      mobile.value = false
    }
  })
})
