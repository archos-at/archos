'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { handModelView, parseModelView, pickStageModel, useProjectBimModels } from '@/features/bim/model-handoff'
import type { FileItem } from '../file-types'
import { modelFile } from '../lib/model-file'

const MODEL_PARAMS = ['model', 'element', 'hl', 'storey', 'xray', 'tab', 'view', 'cut', 'cutup', 'proj', 'mark']

export function useModelLink({
  enabled,
  files,
  projectId,
  openId,
  open,
}: {
  enabled: boolean
  files: readonly FileItem[]
  projectId: string | null
  openId: string | null
  open: (file: FileItem) => void
}): void {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const searchParams = useSearchParams()
  const wanted = enabled ? searchParams?.get('model')?.trim() || null : null
  const models = useProjectBimModels(wanted && projectId ? projectId : null)
  const handled = useRef<{ link: string; documentId: string } | null>(null)

  useEffect(() => {
    if (!wanted) {
      handled.current = null
      return
    }
    if (handled.current?.link === wanted) return
    const listed = files.find((file) => file.filename.toLowerCase() === wanted.toLowerCase()) ?? null
    const header = listed || !models.data ? null : pickStageModel(models.data, wanted)
    const file = listed ?? (header ? modelFile(header) : null)
    if (!file) return
    handled.current = { link: wanted, documentId: file.id }
    const view = parseModelView(searchParams?.toString() ?? '')
    handModelView(file.id, listed || header?.filename === wanted ? { ...view, model: undefined } : view)
    open(file)
  }, [wanted, files, models.data, searchParams, open])

  useEffect(() => {
    const link = handled.current
    if (!wanted || !link || link.link !== wanted || openId !== link.documentId) return
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    for (const key of MODEL_PARAMS) params.delete(key)
    const query = params.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }, [wanted, openId, searchParams, pathname, router])
}
