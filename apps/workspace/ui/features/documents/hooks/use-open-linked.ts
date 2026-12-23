'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { linkFromPlace, openLinkedDocument } from '../open-linked'

export function useOpenLinked({ besideChat }: { besideChat: boolean }): (href: string) => void {
  const router = useRouter()
  return useCallback(
    (href) => {
      if (!besideChat) return router.push(linkFromPlace(href, window.location.href))
      void openLinkedDocument(href).then((opened) => {
        if (!opened) router.push(href)
      })
    },
    [besideChat, router]
  )
}
