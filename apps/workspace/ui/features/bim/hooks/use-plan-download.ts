'use client'

import { useCallback, useMemo, useState } from 'react'
import { saveBlob } from '@/lib/browser-download'
import { planFilename, type PlanExport, type PlanFormat } from '../lib/plan-export'

/** The menu asks, the canvas draws: a nonce between them, as the image capture has. */
export function usePlanDownload(filename: string | null, title: string, kind: 'plan' | 'section') {
  const [asked, setAsked] = useState<{ nonce: number; format: PlanFormat }>({ nonce: 0, format: 'dxf' })
  const [failed, setFailed] = useState<PlanFormat | null>(null)
  const planExport = useMemo<PlanExport>(
    () => ({
      ...asked,
      title,
      onPlan: (file) => {
        setFailed(file === null ? asked.format : null)
        if (file !== null) saveBlob(file, planFilename(filename, asked.format, kind))
      },
    }),
    [asked, filename, title, kind]
  )
  const request = useCallback((format: PlanFormat) => setAsked((previous) => ({ nonce: previous.nonce + 1, format })), [])
  return { planExport, request, failed }
}

export type PlanDownload = ReturnType<typeof usePlanDownload>
