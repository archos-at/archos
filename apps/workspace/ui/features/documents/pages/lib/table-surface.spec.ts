import { checkServer, mount } from '@ui-sdk/core/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tableSurface, type SurfaceTables, type TableSpot } from './table-surface'

const MARKUP = '<root><border></border><column aria-label="Spalte anfügen">+</column><row aria-label="Zeile anfügen">+</row></root>'
const SPOT: TableSpot = { table: 4, frame: { left: 10, top: 20, width: 300, height: 90 }, foot: 112, border: { column: 0, x: 110 } }

const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): PointerEvent =>
  new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...init })

function surface(spotAt: SurfaceTables['spotAt'] = () => SPOT) {
  const resize = { by: vi.fn((distance: number): TableSpot => ({ ...SPOT, border: { column: 0, x: 110 + distance } })), keep: vi.fn(), cancel: vi.fn() }
  let changed = (): void => undefined
  const tables = {
    spotAt: vi.fn(spotAt),
    resize: vi.fn(() => resize),
    append: vi.fn(() => changed()),
    onChange: vi.fn((listener: () => void) => {
      changed = listener
      return () => undefined
    }),
  } satisfies SurfaceTables
  const view = mount(tableSurface, { tables }, MARKUP)
  mounted.push(view)
  const part = (slot: 'border' | 'column' | 'row'): HTMLElement => {
    const element = view.part(slot)
    if (!element) throw new Error(`no ${slot}`)
    return element
  }
  const shown = (): string[] => (['border', 'column', 'row'] as const).filter((slot) => !part(slot).hasAttribute('hidden'))
  const move = async (init: PointerEventInit = {}): Promise<void> => {
    view.root.dispatchEvent(pointer('pointermove', 110, 50, init))
    await view.settle()
  }
  const drag = async (): Promise<void> => {
    part('border').dispatchEvent(pointer('pointerdown', 110, 50, { buttons: 1 }))
    document.dispatchEvent(pointer('pointermove', 150, 50, { buttons: 1 }))
    await view.settle()
  }
  return { view, tables, resize, part, shown, move, drag, change: () => changed() }
}

const mounted: { unmount: () => void }[] = []
beforeEach(() => vi.stubGlobal('__UI_SDK_STRICT__', true))
afterEach(() => {
  for (const view of mounted.splice(0)) view.unmount()
  vi.unstubAllGlobals()
})

describe('the edges of a table', () => {
  it('show under the mouse and go when it leaves', async () => {
    const { view, part, shown, move } = surface()
    expect(shown()).toEqual([])
    await move()
    expect(shown()).toEqual(['border', 'column', 'row'])
    expect(part('column').getAttribute('style')).toContain('left: 310px; top: 20px')
    expect(part('row').getAttribute('style')).toContain('left: 10px; top: 112px')
    view.root.parentElement?.dispatchEvent(pointer('pointerleave', 0, 0))
    await view.settle()
    expect(shown()).toEqual([])
  })

  it('stay away from a finger and from a mouse that is marking text', async () => {
    const { shown, move, tables } = surface()
    await move({ pointerType: 'touch' })
    await move({ buttons: 1 })
    expect(tables.spotAt).not.toHaveBeenCalled()
    expect(shown()).toEqual([])
  })

  it('offer no border to drag where the mouse is on none', async () => {
    const { shown, move } = surface(() => ({ ...SPOT, border: null }))
    await move()
    expect(shown()).toEqual(['column', 'row'])
  })

  it('add a row or a column, and stay for the next one', async () => {
    const { view, tables, part, shown, move } = surface()
    await move()
    await view.click(part('row'))
    await view.click(part('column'))
    expect(tables.append.mock.calls).toEqual([[4, 'row'], [4, 'column']] as unknown as [])
    await view.settle()
    expect(shown()).toEqual(['border', 'column', 'row'])
  })

  it('are out of the tab order, since the same is on the keyboard', () => {
    const { part } = surface()
    expect([part('column').tabIndex, part('row').tabIndex]).toEqual([-1, -1])
  })
})

describe('dragging the border between two columns', () => {
  it('shows the new width at once and keeps it on release', async () => {
    const { view, tables, resize, part, shown, move, drag } = surface()
    await move()
    await drag()
    expect(tables.resize).toHaveBeenCalledWith(4, 0)
    expect(resize.by).toHaveBeenLastCalledWith(40)
    expect(part('border').getAttribute('style')).toContain('left: 145.5px')
    expect(shown()).toEqual(['border'])
    document.dispatchEvent(pointer('pointerup', 150, 50))
    await view.settle()
    expect(resize.keep).toHaveBeenCalledOnce()
    expect(resize.cancel).not.toHaveBeenCalled()
    expect(view.state).toEqual({ spot: null, isMoving: false })
  })

  it('puts it back on Escape', async () => {
    const { view, resize, move, drag } = surface()
    await move()
    await drag()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await view.settle()
    expect(resize.cancel).toHaveBeenCalledOnce()
    expect(resize.keep).not.toHaveBeenCalled()
  })

  it('lets go when somebody else changes the page meanwhile', async () => {
    const { view, resize, move, drag, change } = surface()
    await move()
    await drag()
    change()
    await view.settle()
    document.dispatchEvent(pointer('pointerup', 150, 50))
    await view.settle()
    expect(resize.cancel).toHaveBeenCalledOnce()
    expect(resize.keep).not.toHaveBeenCalled()
  })
})

it('renders on the server with nothing shown', () => {
  checkServer(tableSurface, { tables: surface().tables }, MARKUP)
})
