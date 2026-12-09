'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ViewpointView } from '@/lib/annotations/viewpoint-wire'
import { inPool } from '@/lib/utils/in-pool'
import { readViewpoint } from '../lib/viewpoint-client'

const READ_AT_ONCE = 4
export const MAX_PINNED_MARKS = 100

/** A mark and the view it shows now; a view never changes, a mark gets a new one when a file or a carry brings it. */
export interface MarkView {
  annotationId: string
  viewpointId: string
}

export const markViewKey = (view: MarkView): string => `${view.annotationId}/${view.viewpointId}`

/** The views of the marks asked for, each read once for the life of the stage, by the view it is. */
export function useMarkViewpoints(documentId: string | null, want: readonly MarkView[]) {
  const [viewpoints, setViewpoints] = useState<ReadonlyMap<string, ViewpointView>>(new Map())
  const kept = useRef(new Map<string, ViewpointView>())
  const asked = useRef(new Set<string>())

  useEffect(() => {
    kept.current = new Map()
    asked.current = new Set()
    setViewpoints(new Map())
  }, [documentId])

  const wanted = want.slice(0, MAX_PINNED_MARKS)
  const key = wanted.map(markViewKey).join(',')
  useEffect(() => {
    if (!documentId) return
    const missing = key
      .split(',')
      .filter((id) => id && !asked.current.has(id))
      .map((id) => {
        const [annotationId, viewpointId] = id.split('/')
        return { annotationId, viewpointId }
      })
    if (missing.length === 0) return
    for (const view of missing) asked.current.add(markViewKey(view))
    const map = kept.current
    const seen = asked.current
    void inPool(missing, READ_AT_ONCE, async (view) => {
      try {
        map.set(markViewKey(view), await readViewpoint(documentId, view.annotationId, view.viewpointId))
      } catch {
        seen.delete(markViewKey(view))
      }
    }).then(() => {
      if (kept.current === map) setViewpoints(new Map(map))
    })
  }, [documentId, key])

  const read = useCallback(
    async (annotationId: string, viewpointId?: string): Promise<ViewpointView> => {
      const known = viewpointId ? kept.current.get(markViewKey({ annotationId, viewpointId })) : undefined
      if (known) return known
      if (!documentId) throw new Error('no model')
      const viewpoint = await readViewpoint(documentId, annotationId, viewpointId)
      if (viewpointId) {
        kept.current.set(markViewKey({ annotationId, viewpointId }), viewpoint)
        setViewpoints(new Map(kept.current))
      }
      return viewpoint
    },
    [documentId]
  )

  return { viewpoints, read }
}
