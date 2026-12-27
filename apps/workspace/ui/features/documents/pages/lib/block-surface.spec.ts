import { checkServer, mount } from '@ui-sdk/core/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DropPlace } from './block-moves'
import { blockSurface, type BlockSpot, type SurfaceBlocks } from './block-surface'

const MARKUP = '<root><handle><add aria-label="Element hinzufügen">+</add><grip aria-label="Element verschieben">::</grip></handle><line></line><sweep></sweep></root>'
const RUN = { from: 0, to: 6 }
const SPOT: BlockSpot = { run: RUN, x: 12, y: 40, isNarrow: false }
const PLACE = { at: 12, side: 'before' } as unknown as DropPlace

const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): PointerEvent =>
  new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...init })

function surface(overrides: Partial<SurfaceBlocks> = {}) {
  const covering = { cover: vi.fn(), cancel: vi.fn() }
  const blocks = {
    spotAt: vi.fn(() => SPOT),
    isMargin: vi.fn(() => false),
    pick: vi.fn((run: typeof RUN) => run),
    pictureOf: vi.fn(() => ({ from: document.body, picture: document.createElement('p') })),
    dropAt: vi.fn(() => ({ place: PLACE, line: { left: 0, top: 80, width: 300, height: 2 } })),
    drop: vi.fn(() => 'Verschoben'),
    sweep: vi.fn(() => covering),
    putCaret: vi.fn(),
    extendTo: vi.fn(() => false),
    onChange: vi.fn(() => () => undefined),
    ...overrides,
  } satisfies SurfaceBlocks
  const onAdd = vi.fn()
  const onGrip = vi.fn()
  const view = mount(blockSurface, { blocks, onAdd, onGrip }, MARKUP)
  const part = (slot: 'handle' | 'add' | 'grip' | 'line' | 'sweep'): HTMLElement => {
    const element = view.part(slot)
    if (!element) throw new Error(`no ${slot}`)
    return element
  }
  const lookAt = async (): Promise<void> => {
    view.root.dispatchEvent(pointer('pointermove', 100, 50))
    await view.settle()
  }
  const dragGrip = async (end: 'drop' | 'escape'): Promise<void> => {
    part('grip').dispatchEvent(pointer('pointerdown', 12, 40, { buttons: 1 }))
    document.dispatchEvent(pointer('pointermove', 30, 90, { buttons: 1 }))
    await view.settle()
    if (end === 'drop') document.dispatchEvent(pointer('pointerup', 30, 90))
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await view.settle()
  }
  mounted.push(view)
  return { view, blocks, covering, onAdd, onGrip, part, lookAt, dragGrip }
}

const mounted: { unmount: () => void }[] = []
beforeEach(() => vi.stubGlobal('__UI_SDK_STRICT__', true))
afterEach(() => {
  for (const view of mounted.splice(0)) view.unmount()
  vi.unstubAllGlobals()
})

describe('the handle beside a block', () => {
  it('appears at the block under the mouse and goes when the mouse leaves', async () => {
    const { view, part, lookAt } = surface()
    expect(part('handle').hasAttribute('hidden')).toBe(true)
    await lookAt()
    expect(part('handle').hasAttribute('hidden')).toBe(false)
    expect(part('handle').getAttribute('style')).toContain('top: 40px')
    view.root.dispatchEvent(pointer('pointerleave', 0, 0))
    await view.settle()
    expect(part('handle').hasAttribute('hidden')).toBe(true)
  })

  it('stays away from a finger', async () => {
    const { view, part, blocks } = surface()
    view.root.dispatchEvent(pointer('pointermove', 100, 50, { pointerType: 'touch' }))
    await view.settle()
    expect(blocks.spotAt).not.toHaveBeenCalled()
    expect(part('handle').hasAttribute('hidden')).toBe(true)
  })

  it('adds below the block and opens the block’s menu', async () => {
    const { view, part, onAdd, onGrip, lookAt } = surface()
    await lookAt()
    await view.click(part('add'))
    expect(onAdd).toHaveBeenCalledWith(RUN)
    await view.click(part('grip'))
    expect(onGrip).toHaveBeenCalledWith(RUN, part('grip'), expect.any(MouseEvent))
  })

  it('extends what is chosen up to its block with Shift, and opens its menu only when nothing was', async () => {
    const extending = surface({ extendTo: vi.fn(() => true) })
    await extending.lookAt()
    extending.part('grip').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    expect(extending.blocks.extendTo).toHaveBeenCalledWith(RUN)
    expect(extending.onGrip).not.toHaveBeenCalled()

    const plain = surface()
    await plain.lookAt()
    plain.part('grip').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    expect(plain.onGrip).toHaveBeenCalledOnce()
  })

  it('is out of the tab order, since the same is on the keyboard', () => {
    const { part } = surface()
    expect([part('add').tabIndex, part('grip').tabIndex]).toEqual([-1, -1])
  })
})

describe('dragging a block', () => {
  it('drops it where the line stood and says so', async () => {
    const { view, blocks, lookAt, dragGrip } = surface()
    await lookAt()
    await dragGrip('drop')
    expect(blocks.drop).toHaveBeenCalledWith(RUN, PLACE)
    expect(view.announced).toContain('Verschoben')
    expect(view.state.isMoving).toBe(false)
  })

  it('leaves everything in place on Escape', async () => {
    const { view, blocks, part, lookAt, dragGrip } = surface()
    await lookAt()
    await dragGrip('escape')
    expect(blocks.drop).not.toHaveBeenCalled()
    expect(part('line').hasAttribute('hidden')).toBe(true)
    expect(view.state.isMoving).toBe(false)
  })
})

describe('a mouse pressed in the margin', () => {
  const press = async (surfaceView: ReturnType<typeof surface>, to: number): Promise<void> => {
    surfaceView.view.root.dispatchEvent(pointer('pointerdown', 10, 10, { buttons: 1 }))
    document.dispatchEvent(pointer('pointermove', to, to, { buttons: 1 }))
    await surfaceView.view.settle()
    document.dispatchEvent(pointer('pointerup', to, to))
    await surfaceView.view.settle()
  }

  it('selects the blocks it is dragged over', async () => {
    const swept = surface({ isMargin: () => true })
    await press(swept, 90)
    expect(swept.covering.cover).toHaveBeenCalledWith({ left: 10, top: 10, width: 80, height: 80 })
    expect(swept.blocks.putCaret).not.toHaveBeenCalled()
    expect(swept.part('sweep').hasAttribute('hidden')).toBe(true)
  })

  it('may be pressed anywhere in what scrolls the sheet, beside it too', async () => {
    document.body.dataset.pageCanvas = ''
    const swept = surface({ isMargin: () => true })
    delete document.body.dataset.pageCanvas
    document.documentElement.dispatchEvent(pointer('pointerdown', 10, 10, { buttons: 1 }))
    document.dispatchEvent(pointer('pointermove', 90, 90, { buttons: 1 }))
    await swept.view.settle()
    document.dispatchEvent(pointer('pointerup', 90, 90))
    expect(swept.covering.cover).toHaveBeenCalledWith({ left: 10, top: 10, width: 80, height: 80 })
  })

  it('gives the selection back on Escape', async () => {
    const swept = surface({ isMargin: () => true })
    swept.view.root.dispatchEvent(pointer('pointerdown', 10, 10, { buttons: 1 }))
    document.dispatchEvent(pointer('pointermove', 90, 90, { buttons: 1 }))
    await swept.view.settle()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await swept.view.settle()
    expect(swept.covering.cancel).toHaveBeenCalledOnce()
    expect(swept.view.state).toMatchObject({ isMoving: false, swept: null })
  })

  it('puts the caret on the line when it is only clicked', async () => {
    const clicked = surface({ isMargin: () => true })
    await press(clicked, 10)
    expect(clicked.covering.cover).not.toHaveBeenCalled()
    expect(clicked.blocks.putCaret).toHaveBeenCalledWith(10, 10, false)
  })
})

it('renders on the server with everything but the page hidden', () => {
  checkServer(blockSurface, { blocks: {} as SurfaceBlocks }, MARKUP)
})
