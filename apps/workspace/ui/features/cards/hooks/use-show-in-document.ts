'use client'

import { usePathname, useRouter } from 'next/navigation'
import { fetchDocumentProjectId } from '@/adapters/api/document-project-client'
import { useChatStore } from '@/features/chat/store'
import { openReviewAt } from '@/features/documents/lib/open-review'
import { placeOfDocument, type CanvasActivityDocument } from '../lib/canvas-activity'

export type ShowInDocument = (annotationId: string) => void

export function useShowInDocument(document: CanvasActivityDocument): (annotationId: string) => Promise<boolean> {
  const router = useRouter()
  const pathname = usePathname()
  const chatProjectId = useChatStore((s) => s.projectId)
  return async (annotationId) => {
    const place = await placeOfDocument(document, chatProjectId, fetchDocumentProjectId)
    const result = await openReviewAt(
      { documentId: document.id, annotationId },
      {
        projectId: place.projectId,
        source: place.source,
        location: pathname ? { pathname, search: window.location.search, hash: window.location.hash } : undefined,
        navigate: (href, how) => (how === 'push' ? router.push(href) : router.replace(href, { scroll: false })),
      }
    )
    return result !== 'unavailable'
  }
}
