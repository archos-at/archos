'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { openDocumentPeek, type DocumentPeekTarget } from '../lib/open-filed-document'

const PROJECT_FILES = /^\/app\/projects\/([^/]+)\//

export function storedDocumentIn(href: string): DocumentPeekTarget | null {
  const { pathname, searchParams } = new URL(href, 'http://in-app.invalid')
  const documentId = searchParams.get('doc')
  if (!documentId) return null
  const projectId = PROJECT_FILES.exec(pathname)?.[1] ?? null
  return projectId ? { documentId, source: 'project', projectId: decodeURIComponent(projectId) } : { documentId, source: 'office' }
}

export function useOpenLinked({ besideChat }: { besideChat: boolean }): (href: string) => void {
  const router = useRouter()
  return useCallback(
    (href) => {
      const target = besideChat ? storedDocumentIn(href) : null
      if (!target) return router.push(href)
      void openDocumentPeek(target).then((opened) => {
        if (!opened) router.push(href)
      })
    },
    [besideChat, router]
  )
}
