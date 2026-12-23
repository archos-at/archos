'use client'

import type { ReactNode } from 'react'
import { useSharedModel } from '@/features/cad'
import { newestFiled } from '@/lib/cad/states/state-wire'
import { FiledModelStarters } from '../components/ModelStarters'

/** What the copied model a question is about answers; null when it is about any other file, or about none. */
export function useAskedModelStart(projectId: string, documentId: string | null): ReactNode {
  const { shared } = useSharedModel(projectId, documentId, null)
  const model = shared && newestFiled([shared])
  return model && <FiledModelStarters projectId={projectId} model={model} isNamedAbove />
}
