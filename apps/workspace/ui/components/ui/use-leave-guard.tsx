'use client'

import { useEffect, useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { UnsavedEditConfirm } from '@/components/ui/unsaved-edit-confirm'

function leavingLink(event: MouseEvent): URL | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null
  if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download')) return null
  if (link.target && link.target !== '_self') return null
  const to = new URL(link.href)
  return to.origin === location.origin && to.pathname + to.search !== location.pathname + location.search ? to : null
}

/** Asks before a link or a closed tab drops what is not saved. */
export function useLeaveGuard(dirty: boolean): JSX.Element {
  const router = useRouter()
  const [to, setTo] = useState<string | null>(null)
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent): void => {
      event.preventDefault()
      event.returnValue = ''
    }
    const ask = (event: MouseEvent): void => {
      const link = leavingLink(event)
      if (!link) return
      event.preventDefault()
      event.stopPropagation()
      setTo(link.pathname + link.search + link.hash)
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', ask, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', ask, true)
    }
  }, [dirty])
  return (
    <UnsavedEditConfirm
      open={to !== null}
      onOpenChange={(open) => (open ? undefined : setTo(null))}
      onConfirm={() => {
        setTo(null)
        if (to) router.push(to)
      }}
    />
  )
}
