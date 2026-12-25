'use client'

import type { AsyncState } from '../lib/async-request'
import { selectElement, type BimElementDetail } from '../lib/model-query-results'
import { useModelQuery } from './use-model-query'

export function useBimElementDetail(
  modelId: string | null,
  globalId: string | null
): AsyncState<BimElementDetail> {
  return useModelQuery(modelId, globalId ? { op: 'element', globalId } : null, selectElement)
}
