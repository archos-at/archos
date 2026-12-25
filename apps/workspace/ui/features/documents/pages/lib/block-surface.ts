import { announce, bindDrag, bindDragPreview, createAutoScroll, definePrimitive, dragThreshold, live, prepareAnnouncements } from '@ui-sdk/core'
import type { DropPlace } from './block-moves'
import type { BlockRun } from './block-selection'
import { scrollerOf } from './page-view'

export interface Point {
  readonly x: number
  readonly y: number
}

export interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface BlockSpot {
  readonly run: BlockRun
  readonly x: number
  readonly y: number
  readonly isNarrow: boolean
}

export interface SurfaceBlocks {
  readonly spotAt: (x: number, y: number) => BlockSpot | null
  readonly isMargin: (x: number, y: number, target: EventTarget | null) => boolean
  readonly pick: (run: BlockRun) => BlockRun
  readonly pictureOf: (run: BlockRun) => { from: HTMLElement; picture: HTMLElement } | null
  readonly dropAt: (x: number, y: number, run: BlockRun) => { place: DropPlace; line: Box } | null
  readonly drop: (run: BlockRun, place: DropPlace) => string
  readonly sweep: () => { cover: (box: Box) => void; cancel: () => void }
  readonly putCaret: (x: number, y: number, isExtending: boolean) => void
  readonly extendTo: (run: BlockRun) => boolean
  readonly onChange: (listener: () => void) => () => void
}

export interface BlockSurfaceOptions {
  blocks: SurfaceBlocks
  isHeld?: boolean
  onAdd?: (run: BlockRun) => void
  onGrip?: (run: BlockRun, grip: HTMLElement, press?: Event) => void
}

interface BlockSurfaceState {
  readonly spot: BlockSpot | null
  readonly line: Box | null
  readonly swept: Box | null
  readonly isMoving: boolean
}

export const PAGE_CANVAS = '[data-page-canvas]'

const between = (one: Point, other: Point): Box => ({ left: Math.min(one.x, other.x), top: Math.min(one.y, other.y), width: Math.abs(one.x - other.x), height: Math.abs(one.y - other.y) })
export const placed = ({ left, top, width, height }: Box): string => `left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px`
const isMain = (event: PointerEvent | MouseEvent): boolean => event.button === 0 && !(event instanceof PointerEvent && event.pointerType === 'touch')

export const blockSurface = definePrimitive({
  name: 'block-surface',
  options: { blocks: 'value', isHeld: 'boolean', onAdd: 'callback', onGrip: 'callback' },
  state: (_options: BlockSurfaceOptions): BlockSurfaceState => ({ spot: null, line: null, swept: null, isMoving: false }),
  live: ['spot', 'line', 'swept', 'isMoving'],
  api: (context) => {
    const { store } = context
    const blocks = (): SurfaceBlocks => context.options().blocks
    let looking = 0
    let stopFollowing = (): void => undefined
    let finish = (): void => undefined

    const fromPage = ({ x, y }: Point): Point => {
      const outer = context.element('root')?.getBoundingClientRect()
      return { x: x - (outer?.left ?? 0), y: y - (outer?.top ?? 0) }
    }
    const toPage = ({ x, y }: Point): Point => {
      const outer = context.element('root')?.getBoundingClientRect()
      return { x: x + (outer?.left ?? 0), y: y + (outer?.top ?? 0) }
    }
    const onSurface = (box: Box): Box => {
      const { x, y } = fromPage({ x: box.left, y: box.top })
      return { ...box, left: x, top: y }
    }
    const leave = (): void => {
      cancelAnimationFrame(looking)
      if (store.get().spot && !store.get().isMoving && !context.options().isHeld) store.set({ spot: null })
    }
    const begin = (end: () => void): void => {
      stopFollowing()
      finish()
      cancelAnimationFrame(looking)
      finish = () => {
        finish = () => undefined
        end()
      }
    }
    context.onDestroy(() => {
      cancelAnimationFrame(looking)
      stopFollowing()
      finish()
    })

    return {
      leave,
      watch: () => blocks().onChange(leave),
      look(event: PointerEvent): void {
        if (event.pointerType === 'touch' || event.buttons > 0 || store.get().isMoving || context.options().isHeld) return
        const { clientX, clientY } = event
        cancelAnimationFrame(looking)
        if (event.target instanceof Node && context.element('handle')?.contains(event.target)) return
        looking = requestAnimationFrame(() => {
          const spot = blocks().spotAt(clientX, clientY)
          store.set({ spot: spot && { ...spot, ...fromPage(spot) } })
        })
      },
      add(): void {
        const { spot } = store.get()
        if (spot) context.options().onAdd?.(spot.run)
      },
      openMenu(grip: HTMLElement, press?: Event): void {
        const { spot } = store.get()
        if (!spot || (press instanceof MouseEvent && press.shiftKey && blocks().extendTo(spot.run))) return
        context.options().onGrip?.(blocks().pick(spot.run), grip, press)
      },
      carry(event: PointerEvent, grip: HTMLElement): void {
        const { spot } = store.get()
        if (!spot || !isMain(event)) return
        const run = blocks().pick(spot.run)
        let last: Point = { x: event.clientX, y: event.clientY }
        let place: DropPlace | null = null
        let preview: ReturnType<typeof bindDragPreview> | undefined
        const aim = (): void => {
          const found = blocks().dropAt(last.x, last.y, run)
          place = found?.place ?? null
          store.set({ line: found && onSurface(found.line) })
        }
        const scroll = createAutoScroll({ onScroll: aim })
        begin(() => {
          scroll.stop()
          preview?.remove()
          if (store.get().isMoving) store.set({ isMoving: false, line: null, spot: null })
        })
        stopFollowing = bindDrag(grip, event, {
          threshold: dragThreshold,
          cancelOnEscape: true,
          onStart: () => {
            const shown = blocks().pictureOf(run)
            if (!shown) return false
            store.set({ isMoving: true })
            preview = bindDragPreview(shown.from, last)
            preview.el.className = 'list-none opacity-60'
            preview.el.replaceChildren(shown.picture)
            return true
          },
          onMove: ({ x, y }) => {
            last = { x, y }
            preview?.move(x, y)
            aim()
            scroll.update(x, y)
          },
          onEnd: (_event, isCanceled) => {
            const goal = isCanceled ? null : place
            const wasMoving = store.get().isMoving
            finish()
            if (goal && wasMoving) announce(blocks().drop(run, goal), { doc: grip.ownerDocument })
          },
        })
      },
      sweep(event: PointerEvent, root: HTMLElement): void {
        const start = fromPage({ x: event.clientX, y: event.clientY })
        let last: Point = { x: event.clientX, y: event.clientY }
        let covering: ReturnType<SurfaceBlocks['sweep']> | undefined
        const cover = (): void => {
          const box = between(toPage(start), last)
          store.set({ swept: onSurface(box) })
          covering?.cover(box)
        }
        const scroll = createAutoScroll({ onScroll: cover })
        begin(() => {
          scroll.stop()
          if (covering) store.set({ isMoving: false, swept: null })
        })
        stopFollowing = bindDrag(root, event, {
          threshold: dragThreshold,
          cancelOnEscape: true,
          onStart: () => {
            covering = blocks().sweep()
            store.set({ isMoving: true, spot: null })
          },
          onMove: ({ x, y }) => {
            last = { x, y }
            cover()
            scroll.update(x, y)
          },
          onEnd: (_event, isCanceled) => {
            finish()
            if (!covering) blocks().putCaret(last.x, last.y, event.shiftKey)
            else if (isCanceled) covering.cancel()
          },
        })
      },
      startsSweep: (event: PointerEvent | MouseEvent): boolean => isMain(event) && blocks().isMargin(event.clientX, event.clientY, event.target),
    }
  },
  slots: (slot) => ({
    root: slot({
      on: {
        pointermove: (event, { api }) => api.look(event),
        pointerleave: (_event, { api }) => api.leave(),
      },
      bind: (el, { api }) => {
        const keepSelection = (event: MouseEvent): void => {
          if (!api.startsSweep(event)) return
          event.preventDefault()
          event.stopPropagation()
        }
        const sweepFrom = (event: PointerEvent): void => {
          if (api.startsSweep(event)) api.sweep(event, el)
        }
        const sheet = el.closest<HTMLElement>(PAGE_CANVAS)
        const canvas = sheet ? scrollerOf(sheet) : el
        canvas.addEventListener('pointerdown', sweepFrom)
        canvas.addEventListener('mousedown', keepSelection, true)
        prepareAnnouncements(el.ownerDocument)
        const stopWatching = api.watch()
        return () => {
          canvas.removeEventListener('pointerdown', sweepFrom)
          canvas.removeEventListener('mousedown', keepSelection, true)
          stopWatching()
        }
      },
    }),
    handle: slot({
      live: live((state) => ({
        hidden: state.spot === null ? '' : undefined,
        'data-narrow': state.spot?.isNarrow ? '' : undefined,
        'data-moving': state.isMoving ? '' : undefined,
        style: state.spot === null ? undefined : `left: ${state.spot.x}px; top: ${state.spot.y}px`,
      })),
    }),
    add: slot({
      role: 'button',
      focus: 'native',
      attrs: () => ({ type: 'button', tabindex: '-1' }),
      press: ({ api }) => api.add(),
      on: { mousedown: (event) => event.preventDefault() },
    }),
    grip: slot({
      role: 'button',
      focus: 'native',
      attrs: () => ({ type: 'button', tabindex: '-1', 'aria-haspopup': 'menu' }),
      press: ({ el, api }, event) => {
        if (el) api.openMenu(el, event)
      },
      on: {
        mousedown: (event) => event.preventDefault(),
        pointerdown: (event, { el, api }) => {
          if (el) api.carry(event, el)
        },
      },
    }),
    line: slot({
      attrs: () => ({ 'aria-hidden': 'true' }),
      live: live((state) => ({ hidden: state.line === null ? '' : undefined, style: state.line ? placed(state.line) : undefined })),
    }),
    sweep: slot({
      attrs: () => ({ 'aria-hidden': 'true' }),
      live: live((state) => ({ hidden: state.swept === null ? '' : undefined, style: state.swept ? placed(state.swept) : undefined })),
    }),
  }),
  agent: { actions: [] },
})
