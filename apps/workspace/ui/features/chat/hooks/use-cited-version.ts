'use client'

import { useEffect, useState } from 'react'
import { useDocumentsGeneration } from '@/lib/documents/document-changes'
import { documentLifecycleClient } from '@/lib/documents/lifecycle-client'
import type { DocumentVersionListResponse } from '@/lib/documents/lifecycle-types'
import {
  CITED_AS_TODAY,
  CITED_UNCHECKED,
  citedVersionKey,
  citedVersionOf,
  citedVersionStanding,
  type CitedVersion,
  type CitedVersionStanding,
} from '../lib/citations/cited-version'
import type { CitationRef } from '../lib/citations'

const listings = new Map<string, Promise<DocumentVersionListResponse>>()
let listedGeneration = -1

const listingOf = (documentId: string, generation: number): Promise<DocumentVersionListResponse> => {
  if (generation !== listedGeneration) {
    listings.clear()
    listedGeneration = generation
  }
  const held = listings.get(documentId)
  if (held) return held
  const loading = documentLifecycleClient.listVersions(documentId)
  listings.set(documentId, loading)
  loading.catch(() => listings.delete(documentId))
  return loading
}

export const loadCitedVersionStanding = async (
  cited: CitedVersion,
  generation: number,
  documentContentType?: string | null
): Promise<CitedVersionStanding> => {
  try {
    return citedVersionStanding(cited, await listingOf(cited.documentId, generation), documentContentType)
  } catch {
    return CITED_UNCHECKED
  }
}

export interface CitedVersionState extends CitedVersionStanding {
  cited: CitedVersion | null
}

export const useCitedVersion = (citation: CitationRef): CitedVersionState => {
  const cited = citedVersionOf(citation)
  const generation = useDocumentsGeneration()
  const key = cited ? `${generation}:${cited.documentId}:${citedVersionKey(cited)}` : null
  const [known, setKnown] = useState<{ key: string; standing: CitedVersionStanding } | null>(null)

  useEffect(() => {
    if (!cited || !key) return
    let live = true
    void loadCitedVersionStanding(cited, generation).then((standing) => {
      if (live) setKnown({ key, standing })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return { cited, ...(known?.key === key && known ? known.standing : CITED_AS_TODAY) }
}
