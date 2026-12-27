'use client'

import { useRouter } from 'next/navigation'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { documentTitle } from '@/lib/documents/display-name'
import type { FileItem } from '../file-types'
import { linkFromPlace, openLinkedDocument, storedDocumentIn } from '../open-linked'
import { useShownTitle } from '../pages/lib/shown-titles'
import { linkFollowed } from '../stores/page-trail'

export function useOpenLinked({ from, besideChat }: { from: FileItem; besideChat: boolean }): (href: string) => void {
  const router = useRouter()
  const title = useShownTitle(from.id) ?? documentTitle(from)
  return useStableCallback((href) => {
    const to = storedDocumentIn(href)?.documentId
    if (to && to !== from.id) linkFollowed(from, title, to)
    if (!besideChat) return router.push(linkFromPlace(href, window.location.href))
    void openLinkedDocument(href).then((opened) => {
      if (!opened) router.push(href)
    })
  })
}
