'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { flushSync } from 'react-dom'
import './excalidraw-assets'
import { Excalidraw, MainMenu } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { DrawingView, StoredElement } from '@/lib/plan-drawings/wire'
import { sceneOf } from './plan-render'
import { carriedTo, samePlace, scrollOn, standing, zoomOf, type PageView } from './plan-scene'
import { SKETCH_FONT_FAMILY, SKETCH_FONT_SIZE } from './sketch-from-model'

type ExcalidrawApi = Parameters<NonNullable<React.ComponentProps<typeof Excalidraw>['excalidrawAPI']>>[0]

const REPAINT_EVERY_MS = 160
const SETTLED_MS = 60
/** The viewer's own wheel zooms by this for each unit of deltaY. */
const WHEEL_ZOOM = 0.002

export interface PlanCanvasProps {
  drawings: readonly Pick<DrawingView, 'form' | 'elements'>[]
  /** The page drawn on; the canvas follows it as the viewer scrolls and zooms. */
  page: () => HTMLElement | null
  scroller: () => HTMLElement | null
  langCode: string
  readOnly: boolean
  onReady: (elements: () => StoredElement[]) => void
  onDirtyChange: (dirty: boolean) => void
}

const versionOf = (elements: readonly { version: number; isDeleted?: boolean }[]): number =>
  elements.reduce((sum, element) => sum + element.version + (element.isDeleted ? 1 : 0), 0)

export default function PlanCanvas({ drawings, page, scroller, langCode, readOnly, onReady, onDirtyChange }: PlanCanvasProps) {
  const host = useRef<HTMLDivElement | null>(null)
  const api = useRef<ExcalidrawApi | null>(null)
  const painted = useRef<PageView | null>(null)
  const baseline = useRef<number | null>(null)

  const place = useCallback((): PageView | null => {
    const box = host.current?.getBoundingClientRect()
    const sheet = page()?.getBoundingClientRect()
    return box && sheet && sheet.width > 0 ? { left: sheet.left - box.left, top: sheet.top - box.top, width: sheet.width } : null
  }, [page])

  const elements = useMemo(() => {
    const sheet = page()
    const aspect = sheet && sheet.clientWidth > 0 ? sheet.clientHeight / sheet.clientWidth : 1
    return drawings.flatMap((drawing) => [...sceneOf(drawing, aspect)])
  }, [drawings, page])

  useEffect(() => {
    onReady(() => standing(api.current?.getSceneElements() ?? []).map((element) => ({ ...element })) as unknown as StoredElement[])
  }, [onReady])

  useEffect(() => {
    let frame = 0
    let last: PageView | null = null
    let movedAt = 0
    let paintedAt = 0
    const canvases = () => host.current?.querySelectorAll<HTMLElement>('.excalidraw__canvas') ?? []
    const paint = (now: PageView, at: number) => {
      painted.current = now
      paintedAt = at
      const { zoom, scrollX, scrollY } = scrollOn(now)
      const appState = { zoom: { value: zoom }, scrollX, scrollY } as Parameters<ExcalidrawApi['updateScene']>[0]['appState']
      flushSync(() => api.current?.updateScene({ appState }))
      for (const canvas of canvases()) canvas.style.transform = ''
    }
    const follow = (at: number) => {
      frame = requestAnimationFrame(follow)
      const now = place()
      if (!now || !api.current) return
      if (!samePlace(last, now)) {
        last = now
        movedAt = at
      }
      if (samePlace(painted.current, now)) return
      if (!painted.current || at - movedAt >= SETTLED_MS || at - paintedAt >= REPAINT_EVERY_MS) return paint(now, at)
      for (const canvas of canvases()) {
        canvas.style.transformOrigin = '0 0'
        canvas.style.transform = carriedTo(painted.current, now)
      }
    }
    frame = requestAnimationFrame(follow)
    return () => cancelAnimationFrame(frame)
  }, [place])

  useEffect(() => {
    const node = host.current
    if (!node) return
    const wheel = (event: WheelEvent) => {
      const sheet = scroller()
      if (!sheet || !(event.target instanceof HTMLCanvasElement)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.ctrlKey || event.metaKey) sheet.dispatchEvent(new WheelEvent('wheel', event))
      else sheet.scrollBy(event.deltaX, event.deltaY)
    }
    node.addEventListener('wheel', wheel, { capture: true, passive: false })
    return () => node.removeEventListener('wheel', wheel, { capture: true })
  }, [scroller])

  /** Excalidraw moved its own view, by two fingers, a held space or a key: the page moves instead, and the canvas follows it. */
  const onScrollChange = useCallback(
    (scrollX: number, scrollY: number, { value }: { value: number }) => {
      const at = painted.current
      const sheet = scroller()
      const box = host.current?.getBoundingClientRect()
      if (!at || !sheet || !box) return
      const own = scrollOn(at)
      const ratio = value / zoomOf(at)
      const isOwn = Math.abs(ratio - 1) < 1e-4 && Math.abs((scrollX - own.scrollX) * value) < 0.5 && Math.abs((scrollY - own.scrollY) * value) < 0.5
      if (isOwn) return
      painted.current = null
      if (Math.abs(ratio - 1) < 1e-4) {
        sheet.scrollBy((own.scrollX - scrollX) * value, (own.scrollY - scrollY) * value)
        return
      }
      const still = { x: (scrollX * value - at.left * ratio) / (1 - ratio), y: (scrollY * value - at.top * ratio) / (1 - ratio) }
      const at_ = { clientX: box.left + still.x, clientY: box.top + still.y }
      sheet.dispatchEvent(new WheelEvent('wheel', { ...at_, deltaY: -Math.log(ratio) / WHEEL_ZOOM, ctrlKey: true, bubbles: true, cancelable: true }))
    },
    [scroller]
  )

  return (
    <div
      ref={host}
      data-testid="plan-canvas"
      className="h-full w-full [&_.default-sidebar-trigger]:hidden! [&_.excalidraw]:bg-transparent! [&_.zoom-actions]:hidden!"
    >
      <Excalidraw
        excalidrawAPI={(ready) => {
          api.current = ready
        }}
        initialData={{
          elements,
          appState: {
            viewBackgroundColor: 'transparent',
            currentItemFontFamily: SKETCH_FONT_FAMILY,
            currentItemFontSize: SKETCH_FONT_SIZE,
            currentItemRoughness: 1,
            currentItemStrokeColor: '#e03131',
            currentItemStrokeWidth: 1,
          },
          scrollToContent: false,
        }}
        onChange={(scene) => {
          const version = versionOf(scene)
          if (baseline.current === null) {
            baseline.current = version
            api.current?.setActiveTool({ type: 'freedraw' })
            return
          }
          onDirtyChange(version !== baseline.current)
        }}
        onScrollChange={onScrollChange}
        theme="light"
        viewModeEnabled={readOnly}
        langCode={langCode}
        UIOptions={{
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            saveAsImage: false,
            export: false,
            toggleTheme: false,
            changeViewBackgroundColor: false,
          },
          tools: { image: false },
        }}
        validateEmbeddable={() => false}
      >
        <MainMenu>
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.DefaultItems.Help />
        </MainMenu>
      </Excalidraw>
    </div>
  )
}
