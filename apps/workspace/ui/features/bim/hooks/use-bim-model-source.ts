'use client'

import { getJson, type Versioned } from '../lib/async-request'
import { useVersionedRequest } from './use-versioned-request'

const sourceUrlOf = async (modelId: string, signal: AbortSignal): Promise<string> =>
  (await getJson<{ url: string }>(`/api/bim/models/${modelId}/source`, { signal })).url

export function useBimModelSource(
  modelId: string | null,
  enabled: boolean,
  readAt: string | null = null
): Versioned<string> & { reload: () => void } {
  return useVersionedRequest(enabled ? modelId : null, readAt, sourceUrlOf)
}
