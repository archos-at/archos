import { useCallback, useEffect, useRef, useState } from 'react'

import { startBrowserDownload } from '@/lib/browser-download'
import { screenshotFilename } from '../lib/viewer-performance'

export function useStageCapture(modelFilename: string | null) {
  const modelFilenameRef = useRef(modelFilename)
  modelFilenameRef.current = modelFilename

  const [captureFailed, setCaptureFailed] = useState(false)
  const handleCapture = useCallback(
    (dataUrl: string | null) => {
      if (!dataUrl) {
        setCaptureFailed(true)
        return
      }
      setCaptureFailed(false)
      startBrowserDownload(dataUrl, screenshotFilename(modelFilenameRef.current, new Date()))
    },
    []
  )

  useEffect(() => {
    if (!captureFailed) return
    const timer = setTimeout(() => setCaptureFailed(false), 4000)
    return () => clearTimeout(timer)
  }, [captureFailed])

  return { captureFailed, setCaptureFailed, handleCapture, modelFilenameRef }
}
