'use client'

import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useLocale } from '@/i18n'
import type { FileItem } from '../file-types'
import { sortFiles, type FileSort } from '../lib/file-sort'

export interface PreviewSteps {
  previous?: () => void
  next?: () => void
}

interface StepsState extends PreviewSteps {
  openId?: string | null
}

const PreviewStepsContext = createContext<StepsState>({})

export function usePreviewStepsFor(fileId: string): PreviewSteps {
  const { openId, previous, next } = useContext(PreviewStepsContext)
  return openId === fileId ? { previous, next } : {}
}

export function usePreviewSteps(
  files: readonly FileItem[],
  sort: FileSort,
  openId: string | null,
  open: (fileId: string) => void
): StepsState {
  const { locale } = useLocale()
  const ordered = useMemo(() => sortFiles(files, sort, locale), [files, sort, locale])
  return useMemo(() => {
    const at = ordered.findIndex((file) => file.id === openId)
    if (at === -1) return { openId }
    const before = ordered[at - 1]
    const after = ordered[at + 1]
    return {
      openId,
      previous: before ? () => open(before.id) : undefined,
      next: after ? () => open(after.id) : undefined,
    }
  }, [ordered, openId, open])
}

export function PreviewStepsProvider({ steps, children }: { steps: StepsState; children: ReactNode }): ReactNode {
  return <PreviewStepsContext.Provider value={steps}>{children}</PreviewStepsContext.Provider>
}
