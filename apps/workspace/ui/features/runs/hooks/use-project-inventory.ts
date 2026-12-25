'use client'

import { useEffect, useState } from 'react'
import type { FileItem } from '@/features/documents/components/project-file-workspace'
import { toFileItem, type DocumentWireRow } from '@/features/documents/lib/file-item'
import { fetchListingPages } from '@/features/documents/lib/fetch-listing-pages'

export interface InventoryDocument {
  name: string
  file: FileItem
  source: 'project' | 'office'
}

const listing = async (url: string): Promise<DocumentWireRow[]> =>
  (await fetchListingPages<DocumentWireRow>(url)).documents

const toInventory = (rows: DocumentWireRow[], source: InventoryDocument['source']): InventoryDocument[] =>
  rows.map((row) => {
    const file = toFileItem(row)
    return { name: file.filename, file, source }
  })

/** `onFailed` is told when the project's listing could not be read; the next time it is enabled reads again. */
export function useProjectInventory(projectId: string | null, enabled: boolean, onFailed?: () => void): {
  documents: InventoryDocument[] | null
} {
  const [loaded, setLoaded] = useState<{ projectId: string; documents: InventoryDocument[] } | null>(
    null
  )
  const documents = loaded && loaded.projectId === projectId ? loaded.documents : null

  useEffect(() => {
    if (!enabled || !projectId || documents !== null) return
    let cancelled = false
    void Promise.all([
      listing(`/api/documents?projectId=${encodeURIComponent(projectId)}`),
      // An office shelf that is gated off answers 403: the project's own documents still open.
      listing('/api/documents?scope=office_shelf&includeStandards=true').catch(() => []),
    ]).then(
      ([project, officeShelf]) => {
        if (cancelled) return
        setLoaded({
          projectId,
          documents: [...toInventory(project, 'project'), ...toInventory(officeShelf, 'office')],
        })
      },
      () => {
        if (!cancelled) onFailed?.()
      }
    )
    return () => {
      cancelled = true
    }
  }, [enabled, projectId, documents])

  return { documents }
}
