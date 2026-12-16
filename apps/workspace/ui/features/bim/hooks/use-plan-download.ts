'use client'

import { useCallback, useMemo, useState } from 'react'
import { planFilename, type PlanExport, type PlanFormat } from '../lib/plan-export'

function save(file: Blob, name: string): void {
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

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
        if (file !== null) save(file, planFilename(filename, asked.format, kind))
      },
    }),
    [asked, filename, title, kind]
  )
  const request = useCallback((format: PlanFormat) => setAsked((previous) => ({ nonce: previous.nonce + 1, format })), [])
  return { planExport, request, failed }
}

export type PlanDownload = ReturnType<typeof usePlanDownload>
