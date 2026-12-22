'use client'

import { useMemo } from 'react'
import type { Versioned } from '../lib/async-request'
import type { BimViewerElement } from '../lib/model-index'
import { walkBimElements } from '../lib/walk-bim-elements'
import { useVersionedRequest } from './use-versioned-request'

const allElements = (modelId: string, signal: AbortSignal): Promise<BimViewerElement[]> => walkBimElements(modelId, {}, signal)

export function useBimElements(
  modelId: string | null,
  readAt: string | null = null
): Versioned<BimViewerElement[]> & { reload: () => void } {
  return useVersionedRequest(modelId, readAt, allElements)
}

export function useElementTypes(elements: readonly BimViewerElement[]): string[] {
  return useMemo(
    () => [...new Set(elements.map((element) => element.ifcType))].sort(),
    [elements]
  )
}
