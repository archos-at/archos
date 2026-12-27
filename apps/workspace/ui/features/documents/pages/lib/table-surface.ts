import { bindDrag, definePrimitive, live } from '@ui-sdk/core'
import { placed, type Box } from './block-surface'

export interface TableSpot {
  readonly table: number
  readonly frame: Box
  readonly foot: number
  readonly border: { readonly column: number; readonly x: number } | null
}

export interface TableResize {
  readonly by: (distance: number) => TableSpot | null
  readonly keep: () => void
  readonly cancel: () => void
}

export interface SurfaceTables {
  readonly spotAt: (x: number, y: number) => TableSpot | null
  readonly resize: (table: number, column: number) => TableResize | null
  readonly append: (table: number, what: 'row' | 'column') => void
  readonly onChange: (listener: () => void) => () => void
}

export interface TableSurfaceOptions {
  tables: SurfaceTables
}

interface TableSurfaceState {
  readonly spot: TableSpot | null
  readonly isMoving: boolean
}

const GRIP = 9
const STRIP = 14

export const tableSurface = definePrimitive({
  name: 'table-surface',
  options: { tables: 'value' },
  state: (_options: TableSurfaceOptions): TableSurfaceState => ({ spot: null, isMoving: false }),
  live: ['spot', 'isMoving'],
  api: (context) => {
    const { store } = context
    const tables = (): SurfaceTables => context.options().tables
    let looking = 0
    let pointer = { x: 0, y: 0 }
    let stopMoving = (): void => undefined

    const onSurface = (spot: TableSpot | null): TableSpot | null => {
      const outer = context.element('root')?.getBoundingClientRect()
      if (!spot || !outer) return null
      const { frame, foot, border } = spot
      return {
        ...spot,
        frame: { ...frame, left: frame.left - outer.left, top: frame.top - outer.top },
        foot: foot - outer.top,
        border: border && { ...border, x: border.x - outer.left },
      }
    }
    const lookAgain = (): void => {
      cancelAnimationFrame(looking)
      looking = requestAnimationFrame(() => store.set({ spot: onSurface(tables().spotAt(pointer.x, pointer.y)) }))
    }
    const leave = (): void => {
      cancelAnimationFrame(looking)
      if (store.get().spot && !store.get().isMoving) store.set({ spot: null })
    }
    context.onDestroy(() => {
      cancelAnimationFrame(looking)
      stopMoving()
    })

    return {
      leave,
      watch: () =>
        tables().onChange(() => {
          stopMoving()
          leave()
        }),
      look(event: PointerEvent): void {
        if (event.pointerType === 'touch' || event.buttons > 0 || store.get().isMoving) return
        pointer = { x: event.clientX, y: event.clientY }
        lookAgain()
      },
      append(what: 'row' | 'column'): void {
        const { spot } = store.get()
        if (!spot) return
        tables().append(spot.table, what)
        lookAgain()
      },
      drag(event: PointerEvent, handle: HTMLElement): void {
        const { spot } = store.get()
        if (!spot?.border || event.button !== 0 || event.pointerType === 'touch') return
        const resize = tables().resize(spot.table, spot.border.column)
        if (!resize) return
        event.preventDefault()
        cancelAnimationFrame(looking)
        const end = (finish: () => void): void => {
          stopMoving = () => undefined
          store.set({ isMoving: false, spot: null })
          finish()
        }
        const stopFollowing = bindDrag(handle, event, {
          cancelOnEscape: true,
          onStart: () => store.set({ isMoving: true }),
          onMove: ({ x }) => store.set({ spot: onSurface(resize.by(x - event.clientX)) }),
          onEnd: (_event, isCanceled) => end(isCanceled ? resize.cancel : resize.keep),
        })
        stopMoving = () => {
          stopFollowing()
          end(resize.cancel)
        }
      },
    }
  },
  slots: (slot) => ({
    root: slot({
      bind: (el, { api }) => {
        const area = el.parentElement ?? el
        area.addEventListener('pointermove', api.look)
        area.addEventListener('pointerleave', api.leave)
        area.addEventListener('scroll', api.leave, true)
        const stopWatching = api.watch()
        return () => {
          area.removeEventListener('pointermove', api.look)
          area.removeEventListener('pointerleave', api.leave)
          area.removeEventListener('scroll', api.leave, true)
          stopWatching()
        }
      },
    }),
    border: slot({
      attrs: () => ({ 'aria-hidden': 'true' }),
      live: live(({ spot, isMoving }) => ({
        hidden: spot?.border ? undefined : '',
        'data-moving': isMoving ? '' : undefined,
        style: spot?.border ? placed({ ...spot.frame, left: spot.border.x - GRIP / 2, width: GRIP }) : undefined,
      })),
      on: {
        mousedown: (event) => event.preventDefault(),
        pointerdown: (event, { el, api }) => {
          if (el) api.drag(event, el)
        },
      },
    }),
    column: slot({
      role: 'button',
      focus: 'native',
      attrs: () => ({ type: 'button', tabindex: '-1' }),
      live: live(({ spot, isMoving }) => ({
        hidden: spot && !isMoving ? undefined : '',
        style: spot ? placed({ ...spot.frame, left: spot.frame.left + spot.frame.width, width: STRIP }) : undefined,
      })),
      press: ({ api }) => api.append('column'),
      on: { mousedown: (event) => event.preventDefault() },
    }),
    row: slot({
      role: 'button',
      focus: 'native',
      attrs: () => ({ type: 'button', tabindex: '-1' }),
      live: live(({ spot, isMoving }) => ({
        hidden: spot && !isMoving ? undefined : '',
        style: spot ? placed({ ...spot.frame, top: spot.foot, height: STRIP }) : undefined,
      })),
      press: ({ api }) => api.append('row'),
      on: { mousedown: (event) => event.preventDefault() },
    }),
  }),
  agent: { actions: [] },
})
