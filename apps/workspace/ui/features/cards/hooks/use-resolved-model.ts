'use client'

import { useMemo } from 'react'
import {
  notReadyModelStatus,
  resolveModelByFilename,
  useProjectBimModels,
  type BimModelHeaderView,
} from '@/features/bim/hooks/use-bim-model'

const NO_MODELS: BimModelHeaderView[] = []

interface ResolvedModel {
  model: BimModelHeaderView | null
  ambiguous: boolean
  notReady: 'extracting' | 'failed' | null
}

export function resolveReadyModel(models: readonly BimModelHeaderView[], modelFile: string | null): ResolvedModel {
  const { model, ambiguous } = resolveModelByFilename(
    models.filter((candidate) => candidate.status === 'ready'),
    modelFile
  )
  return { model, ambiguous, notReady: model ? null : notReadyModelStatus(models, modelFile) }
}

export function useResolvedModel(
  projectId: string | null,
  modelFile: string | null
): ResolvedModel & {
  models: BimModelHeaderView[]
  isLoading: boolean
  error: string | null
} {
  const { data, isLoading, error } = useProjectBimModels(projectId)
  const models = data ?? NO_MODELS
  const resolved = useMemo(() => resolveReadyModel(models, modelFile), [models, modelFile])
  return { ...resolved, models, isLoading: isLoading && data === null, error }
}
