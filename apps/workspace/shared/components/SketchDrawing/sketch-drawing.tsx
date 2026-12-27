'use client'

import dynamic from 'next/dynamic'
import type { JSX } from 'react'
import type { SketchCanvasHandle, SketchCanvasProps } from '@/features/diagrams/sketch/sketch-canvas'
import { useDiagramTheme } from '@/features/diagrams/use-diagram-theme'
import { useLocale, useTranslations } from '@/i18n'
import { diagramsCopy } from '@/i18n/namespaces/diagrams'

export type SketchHandle = Pick<SketchCanvasHandle, 'picture'>

function Waiting({ error }: { error?: Error | null }): JSX.Element {
  const t = useTranslations(diagramsCopy)
  return (
    <div className="text-muted-foreground flex h-full items-center justify-center text-sm" role="status">
      {t(error ? 'sketch.loadFailed' : 'sketch.loading')}
    </div>
  )
}

const SketchCanvas = dynamic(() => import('@/features/diagrams/sketch/sketch-canvas'), {
  ssr: false,
  loading: ({ error }) => <Waiting error={error} />,
})

export type SketchDrawingProps = Omit<SketchCanvasProps, 'theme' | 'langCode' | 'onReady'> & { onReady: (handle: SketchHandle) => void }

/** The canvas to draw a sketch on, in the look and the language of the app; the editor behind it loads when this is shown. */
export function SketchDrawing(props: SketchDrawingProps): JSX.Element {
  const theme = useDiagramTheme()
  const { locale } = useLocale()
  return <SketchCanvas {...props} theme={theme} langCode={locale === 'de' ? 'de-DE' : 'en'} />
}
