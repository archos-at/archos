'use client'

import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { UnsavedEditConfirm } from '@/components/ui/unsaved-edit-confirm'

function sameOriginTarget(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0) return null
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null
  const anchor = (event.target as Element | null)?.closest?.('a[href]')
  if (!(anchor instanceof HTMLAnchorElement)) return null
  if (anchor.target && anchor.target !== '_self') return null
  if (anchor.hasAttribute('download')) return null
  const url = new URL(anchor.href, window.location.href)
  if (url.origin !== window.location.origin) return null
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null
  return `${url.pathname}${url.search}${url.hash}`
}

export function useLeaveGuard(dirty: boolean): JSX.Element {
  const router = useRouter()
  const [pending, setPending] = useState<string | null>(null)
  const dirtyRef = useRef(dirty)
  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty])

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!dirtyRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    const onClick = (event: MouseEvent): void => {
      if (!dirtyRef.current) return
      const href = sameOriginTarget(event)
      if (!href) return
      event.preventDefault()
      event.stopPropagation()
      setPending(href)
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [])

  return (
    <UnsavedEditConfirm
      open={pending !== null}
      onOpenChange={(open) => !open && setPending(null)}
      onConfirm={() => {
        const href = pending
        setPending(null)
        dirtyRef.current = false
        if (href) router.push(href)
      }}
    />
  )
}
