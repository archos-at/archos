'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { clearReviewParams, hostsDocumentBeside, hrefWithParams, REVIEW_PARAM } from '../lib/open-review'
import { useFilePreviewStore } from '../stores/file-preview-store'

export function MarkLinkRelease(): null {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const shown = useFilePreviewStore((state) => state.file !== null && !state.hidden)
  const linked = Boolean(searchParams?.get(REVIEW_PARAM))
  const held = useRef(false)
  useEffect(() => {
    if (shown) {
      held.current = linked
      return
    }
    if (!held.current) return
    held.current = false
    if (!linked || !pathname || !hostsDocumentBeside(pathname)) return
    router.replace(hrefWithParams(pathname, clearReviewParams(new URLSearchParams(searchParams?.toString() ?? ''))), {
      scroll: false,
    })
  }, [shown, linked, pathname, router, searchParams])
  return null
}
