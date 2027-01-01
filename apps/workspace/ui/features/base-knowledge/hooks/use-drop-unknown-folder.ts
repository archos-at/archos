'use client'

import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { BaseKnowledgeFolders } from '@/adapters/api/base-knowledge-client'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { isUuid } from '@/lib/ids'

export function useDropUnknownFolder(asked: string | null, folders: BaseKnowledgeFolders | null, failed: boolean, drop: () => void): void {
  const t = useTranslations(filesCopy)
  const stood = useRef<string | null>(null)
  const leave = useStableCallback(() => {
    toast.error(t('folders.gone'), { id: 'folder-gone' })
    drop()
  })

  useEffect(() => {
    if (stood.current !== asked) stood.current = null
    if (asked === null) return
    if (folders?.folders.some((folder) => folder.id === asked) || folders?.rootId === asked) {
      stood.current = asked
      return
    }
    if (stood.current === null && (folders ? true : failed && !isUuid(asked))) leave()
  }, [asked, folders, failed, leave])
}
