'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './excalidraw-assets'
import {
  convertToExcalidrawElements,
  Excalidraw,
  exportToBlob,
  exportToSvg,
  loadFromBlob,
  MainMenu,
  serializeAsJSON,
} from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import { PICTURE_DENSITY } from '@/shared/components/SketchDrawing/picture-density'
import { MAX_SOURCE_BYTES_BY_KIND } from '@/lib/diagrams/diagram-sources'
import { SKETCH_FONT_FAMILY, SKETCH_FONT_SIZE } from './sketch-from-model'
import { fileableSketchSvg } from './sketch-svg'

type ExcalidrawApi = Parameters<NonNullable<React.ComponentProps<typeof Excalidraw>['excalidrawAPI']>>[0]

export interface SketchCanvasHandle {
  prepare: () => Promise<{ source: string; svg: string }>
  /** The drawing as a PNG that carries its scene, so it can be drawn on again; null when nothing is drawn. */
  picture: () => Promise<Blob | null>
}

export interface SketchCanvasProps {
  initialElements: readonly object[]
  /** Address of a picture made by `picture`, drawn on instead of `initialElements`. */
  initialPicture?: string
  onUnreadable?: () => void
  theme: 'light' | 'dark'
  langCode: string
  onReady: (handle: SketchCanvasHandle) => void
  onDirtyChange: (dirty: boolean) => void
  readOnly?: boolean
}

function sceneVersion(elements: readonly { version: number; isDeleted?: boolean }[]): number {
  return elements.reduce((sum, element) => sum + element.version + (element.isDeleted ? 1 : 0), 0)
}

const PICTURE_MAX_SIDE = 4000
const PADDING = 16
const ON_PAPER = { exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false }

type Elements = ReturnType<typeof convertToExcalidrawElements>

async function elementsInPicture(address: string): Promise<Elements> {
  const response = await fetch(address)
  if (!response.ok) throw new Error(`the picture answered ${response.status}`)
  return (await loadFromBlob(await response.blob(), null, null)).elements as Elements
}

const MAX_SCENE_BYTES = MAX_SOURCE_BYTES_BY_KIND.excalidraw

export class SketchTooLargeError extends Error {
  constructor() {
    super('the sketch is larger than an Excalidraw source may be')
    this.name = 'SketchTooLargeError'
  }
}

export default function SketchCanvas({
  initialElements,
  initialPicture,
  onUnreadable,
  theme,
  langCode,
  onReady,
  onDirtyChange,
  readOnly = false,
}: SketchCanvasProps) {
  const apiRef = useRef<ExcalidrawApi | null>(null)
  const baseline = useRef<number | null>(null)
  const dirty = useRef(false)

  const written = useMemo(
    () => convertToExcalidrawElements(initialElements as unknown as Parameters<typeof convertToExcalidrawElements>[0]),
    [initialElements]
  )
  const [drawn, setDrawn] = useState<Elements | null>(null)
  const elements = initialPicture ? drawn : written
  useEffect(() => {
    if (!initialPicture) return
    let isLeft = false
    void elementsInPicture(initialPicture).then(
      (found) => {
        if (!isLeft) setDrawn(found)
      },
      () => {
        if (!isLeft) onUnreadable?.()
      }
    )
    return () => {
      isLeft = true
    }
  }, [initialPicture, onUnreadable])

  const prepare = useCallback(async () => {
    const api = apiRef.current
    if (!api) throw new Error('the canvas is not ready')
    const scene = api.getSceneElements()
    const appState = api.getAppState()
    const files = api.getFiles()
    const source = serializeAsJSON(scene, appState, files, 'local')
    if (new TextEncoder().encode(source).length > MAX_SCENE_BYTES) throw new SketchTooLargeError()
    const svg = await exportToSvg({
      elements: scene,
      appState: { ...appState, ...ON_PAPER },
      files,
      exportPadding: PADDING,
      skipInliningFonts: true,
    })
    return { source, svg: fileableSketchSvg(svg) }
  }, [])

  const picture = useCallback(async () => {
    const api = apiRef.current
    if (!api) throw new Error('the canvas is not ready')
    const drawing = api.getSceneElements()
    if (drawing.length === 0) return null
    return exportToBlob({
      elements: drawing,
      appState: { ...api.getAppState(), ...ON_PAPER, exportEmbedScene: true },
      files: api.getFiles(),
      mimeType: 'image/png',
      exportPadding: PADDING,
      getDimensions: (width: number, height: number) => {
        const scale = Math.min(PICTURE_DENSITY, PICTURE_MAX_SIDE / Math.max(width, height))
        return { width: width * scale, height: height * scale, scale }
      },
    })
  }, [])

  useEffect(() => {
    onReady({ prepare, picture })
  }, [onReady, picture, prepare])

  if (!elements) return <div className="h-full" aria-busy="true" />

  return (
    <div className="h-full w-full [&_.default-sidebar-trigger]:hidden!" data-testid="sketch-canvas">
      <Excalidraw
        excalidrawAPI={(api) => {
          apiRef.current = api
        }}
        initialData={{
          elements,
          appState: {
            viewBackgroundColor: '#ffffff',
            currentItemFontFamily: SKETCH_FONT_FAMILY,
            currentItemFontSize: SKETCH_FONT_SIZE,
            currentItemRoughness: 1,
            currentItemStrokeWidth: 1,
          },
          scrollToContent: true,
        }}
        onChange={(sceneElements) => {
          const version = sceneVersion(sceneElements)
          if (baseline.current === null) {
            baseline.current = version
            if (sceneElements.length === 0) {
              apiRef.current?.setActiveTool({ type: 'freedraw' })
              return
            }
            requestAnimationFrame(() =>
              apiRef.current?.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.75 })
            )
            return
          }
          if (!dirty.current && version !== baseline.current) {
            dirty.current = true
            onDirtyChange(true)
          }
        }}
        theme={theme}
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
