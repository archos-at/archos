'use client'

import { useCallback, useMemo, useState } from 'react'
import { planFilename, type PlanExport } from '../lib/plan-export'

function saveDxf(dxf: string, name: string): void {
  const url = URL.createObjectURL(new Blob([dxf], { type: 'application/dxf' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

/** The menu asks, the canvas draws: a nonce between them, as the image capture has. */
export function usePlanDownload(filename: string | null) {
  const [nonce, setNonce] = useState(0)
  const [failed, setFailed] = useState(false)
  const planExport = useMemo<PlanExport>(
    () => ({
      nonce,
      onPlan: (dxf) => {
        setFailed(dxf === null)
        if (dxf !== null) saveDxf(dxf, planFilename(filename))
      },
    }),
    [nonce, filename]
  )
  const request = useCallback(() => setNonce((previous) => previous + 1), [])
  return { planExport, request, failed }
}

export type PlanDownload = ReturnType<typeof usePlanDownload>
