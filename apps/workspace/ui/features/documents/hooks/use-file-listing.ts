'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toFileItem, type DocumentWireRow } from '../lib/file-item'
import { fetchListingPages, type ListingPage } from '../lib/fetch-listing-pages'
import { mergeById } from '../lib/merge-by-id'
import type { FileItem } from '../file-types'
import type { ShelfEndpoints } from '../lib/file-shelf'
import { useSettlingRefresh } from './use-settling-refresh'
import { useSettlingStatusReads } from './use-settling-status-reads'

interface ListingBody extends ListingPage<DocumentWireRow> {
  collectionName?: string
}

export interface FileListingOptions {
  endpoints: Pick<ShelfEndpoints, 'list' | 'listParams'>
  agentAuthoredOnly: boolean
  includeArchived: boolean
  enabled?: boolean
}

const NO_FILES: readonly FileItem[] = []

type Commit = 'per-page' | 'at-end'

export function useFileListing({ endpoints, agentAuthoredOnly, includeArchived, enabled = true }: FileListingOptions) {
  const [files, setFiles] = useState<FileItem[]>([])
  const [isLoading, setIsLoading] = useState(enabled)
  const [complete, setComplete] = useState(false)
  const [error, setError] = useState(false)
  const [truncated, setTruncated] = useState(false)
  const [collectionName, setCollectionName] = useState<string | undefined>(undefined)
  const loadGeneration = useRef(0)

  const settlingReads = useSettlingStatusReads(files, setFiles)
  const { beginLoad } = settlingReads
  useSettlingRefresh(enabled ? files : NO_FILES, settlingReads.tick)

  const { list, listParams } = endpoints
  const paramsKey = JSON.stringify(listParams ?? {})
  const url = listingUrl(list, paramsKey, agentAuthoredOnly, includeArchived)
  const shownUrl = useRef<string | null>(null)

  const drain = useCallback(
    (quiet: boolean): Promise<void> => {
      if (!enabled) return Promise.resolve()
      const generation = ++loadGeneration.current
      const withNewerReads = beginLoad()
      const isStale = () => generation !== loadGeneration.current
      const commit: Commit = shownUrl.current !== url ? 'per-page' : 'at-end'
      if (!quiet) {
        if (commit === 'per-page') setIsLoading(true)
        setError(false)
      }
      if (commit === 'per-page') setComplete(false)
      return fetchListingPages<DocumentWireRow, ListingBody>(url, {
        onPage: ({ rows, body, index }) => {
          if (commit === 'at-end' || isStale()) return
          const page = withNewerReads(rows.map(toFileItem))
          if (index === 0) setCollectionName(body.collectionName)
          setFiles((previous) => (index === 0 ? page : mergeById(previous, page)))
          shownUrl.current = url
          setError(false)
          setIsLoading(false)
        },
      })
        .then(({ first, documents, truncated: stoppedEarly }) => {
          if (isStale()) return
          if (commit === 'at-end') {
            setCollectionName(first.collectionName)
            setFiles(withNewerReads(documents.map(toFileItem)))
          }
          shownUrl.current = url
          setTruncated(stoppedEarly)
          setComplete(true)
        })
        .catch(() => {
          if (isStale()) return
          setComplete(true)
          if (quiet && shownUrl.current === url) return
          shownUrl.current = null
          setFiles([])
          setError(true)
          setIsLoading(false)
        })
    },
    [url, beginLoad, enabled]
  )

  const load = useCallback((quiet = false) => drain(quiet), [drain])

  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  }, [load])

  const quietInFlight = useRef(false)
  const quietQueued = useRef(false)
  const reloadQuietly = useCallback(() => {
    if (quietInFlight.current) {
      quietQueued.current = true
      return
    }
    const run = (): void => {
      quietInFlight.current = true
      void loadRef.current(true).finally(() => {
        quietInFlight.current = false
        if (!quietQueued.current) return
        quietQueued.current = false
        run()
      })
    }
    run()
  }, [])

  useEffect(() => {
    void drain(false)
  }, [drain])

  return { files, setFiles, isLoading, complete, error, truncated, collectionName, load, reloadQuietly }
}

function listingUrl(list: string, paramsKey: string, agentAuthoredOnly: boolean, includeArchived: boolean): string {
  const params = new URLSearchParams(JSON.parse(paramsKey) as Record<string, string>)
  if (agentAuthoredOnly) params.set('authoredBy', 'agent')
  if (includeArchived) params.set('includeArchived', 'true')
  const query = params.toString()
  return query ? `${list}?${query}` : list
}
