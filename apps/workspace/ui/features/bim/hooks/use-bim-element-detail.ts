'use client'

import { useState } from 'react'
import type { AsyncState } from '../lib/async-request'
import { selectElement, type BimElementDetail } from '../lib/model-query-results'
import { useModelQuery } from './use-model-query'

export function useBimElementDetail(
  modelId: string | null,
  globalId: string | null,
  readAt: string | null = null
): AsyncState<BimElementDetail> {
  const query = useModelQuery(modelId, globalId ? { op: 'element', globalId } : null, selectElement)
  const [readFor, setReadFor] = useState(readAt)
  const [shown, setShown] = useState<BimElementDetail | null>(null)
  if (readFor !== readAt) {
    setReadFor(readAt)
    query.reload()
  }
  if (query.data && query.data !== shown) setShown(query.data)
  const isReadingAgain = query.isLoading && shown !== null && shown.globalId === globalId
  return isReadingAgain ? { data: shown, isLoading: false, error: null } : query
}
