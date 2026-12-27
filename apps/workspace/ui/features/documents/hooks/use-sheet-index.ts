'use client'

import { useEffect, useState } from 'react'
import type { SheetListResponse } from '@/lib/sheets/sheet-wire'

export const SHEET_INDEX_SHOWN = 200

export function useSheetIndex(projectId: string | undefined, refreshKey: string): SheetListResponse | null {
  const [data, setData] = useState<SheetListResponse | null>(null)

  useEffect(() => {
    if (!projectId) return
    const controller = new AbortController()
    fetch(`/api/projects/${encodeURIComponent(projectId)}/sheets?kind=drawing&limit=${SHEET_INDEX_SHOWN}`, {
      signal: controller.signal,
    })
      .then(async (response) => (response.ok ? ((await response.json()) as SheetListResponse) : null))
      .then((body) => setData(body && Array.isArray(body.sheets) ? body : null))
      .catch(() => {
        if (!controller.signal.aborted) setData(null)
      })
    return () => controller.abort()
  }, [projectId, refreshKey])

  return data
}
