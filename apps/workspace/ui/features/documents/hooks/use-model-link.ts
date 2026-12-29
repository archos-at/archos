'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { handModelView, parseModelView, pickStageModel, useProjectBimModels } from '@/features/bim/model-handoff'
import type { FileItem } from '../file-types'
import { modelFile } from '../lib/model-file'
import { settleAddress } from '@/shared/utils/settle-address'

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
  const t = useTranslations(filesCopy)
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const searchParams = useSearchParams()
  const wanted = enabled ? searchParams?.get('model')?.trim() || null : null
  const link = wanted ? MODEL_PARAMS.map((key) => searchParams?.getAll(key).join(',') ?? '').join('|') : null
  const models = useProjectBimModels(wanted && projectId ? projectId : null)
  const handled = useRef<{ link: string; documentId: string } | null>(null)

  useEffect(() => {
    if (!wanted || !link) {
      handled.current = null
      return
    }
    if (handled.current?.link === link) return
    const listed = files.find((file) => file.filename.toLowerCase() === wanted.toLowerCase()) ?? null
    const header = listed || !models.data ? null : pickStageModel(models.data, wanted)
    const file = listed ?? (header ? modelFile(header) : null)
    if (!file) {
      if (models.data?.length !== 0) return
      toast.error(t('linkGone.model'), { id: 'link-gone' })
      const params = new URLSearchParams(searchParams?.toString() ?? '')
      for (const key of MODEL_PARAMS) params.delete(key)
      const query = params.toString()
      settleAddress(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }))
      return
    }
    handled.current = { link, documentId: file.id }
    const view = parseModelView(searchParams?.toString() ?? '')
    handModelView(file.id, listed || header?.filename === wanted ? { ...view, model: undefined } : view)
    open(file)
  }, [wanted, link, files, models.data, searchParams, open, t, pathname, router])

  useEffect(() => {
    const done = handled.current
    if (!link || !done || done.link !== link || openId !== done.documentId) return
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    for (const key of MODEL_PARAMS) params.delete(key)
    const query = params.toString()
    settleAddress(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }))
  }, [link, openId, searchParams, pathname, router])
}
