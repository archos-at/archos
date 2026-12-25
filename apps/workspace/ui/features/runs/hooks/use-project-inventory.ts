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

const listing = async (url: string): Promise<DocumentWireRow[]> => {
  try {
    return (await fetchListingPages<DocumentWireRow>(url)).documents
  } catch {
    return []
  }
}

const toInventory = (rows: DocumentWireRow[], source: InventoryDocument['source']): InventoryDocument[] =>
  rows.map((row) => {
    const file = toFileItem(row)
    return { name: file.filename, file, source }
  })

export function useProjectInventory(projectId: string | null, enabled: boolean): {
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
      listing('/api/documents?scope=office_shelf&includeStandards=true'),
    ]).then(([project, officeShelf]) => {
      if (cancelled) return
      setLoaded({
        projectId,
        documents: [...toInventory(project, 'project'), ...toInventory(officeShelf, 'office')],
      })
    })
    return () => {
      cancelled = true
    }
  }, [enabled, projectId, documents])

  return { documents }
}
